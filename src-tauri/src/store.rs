//! 本地数据存储层
//!
//! 职责：
//! 1. 统一读写 appDataDir/data 下的 JSON 文件，前端不直接碰文件系统
//! 2. 读取时自动处理首次初始化与损坏恢复（.bak 回滚 / 损坏文件留档）
//! 3. 写入时校验 JSON 合法性 + 大小上限，先写 .tmp 再原子替换
//! 4. open_target 是本应用唯一的外部能力出口，规则从严

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::Manager;

/// 允许操作的数据文件白名单，其它值一律拒绝（防路径穿越）
const STORE_KINDS: [&str; 7] = [
    "tasks",
    "notes",
    "focus",
    "shortcuts",
    "settings",
    "schedules",
    "goals",
];

/// 单个数据文件大小上限：20MB，防异常膨胀打满磁盘
const MAX_STORE_BYTES: usize = 20 * 1024 * 1024;

/// 数据文件结构版本号
const STORE_VERSION: u32 = 1;

/// store_load 的返回值
#[derive(Serialize)]
pub struct StoreLoadResult {
    /// 该 kind 的数据文件内容（合法 JSON 字符串）
    data: String,
    /// 是否发生过损坏恢复
    recovered: bool,
    /// 恢复时给用户的提示文案
    notice: Option<String>,
}

/// 取数据目录：<appDataDir>/data
fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    Ok(base.join("data"))
}

/// 校验 kind 是否在白名单内
fn ensure_kind(kind: &str) -> Result<(), String> {
    if STORE_KINDS.contains(&kind) {
        Ok(())
    } else {
        Err(format!("未知的数据类型：{kind}"))
    }
}

/// 某个 kind 的默认数据（与前端 types.ts 的默认值保持一致）
fn default_data(kind: &str) -> serde_json::Value {
    match kind {
        "settings" => serde_json::json!({ "pomodoroFocusMin": 25, "pomodoroBreakMin": 5 }),
        "focus" => serde_json::json!({ "sessions": [], "active": null }),
        _ => serde_json::json!([]),
    }
}

/// 拼装统一的顶层信封，避免出现「空文件」导致前端解析失败
fn build_envelope(data: serde_json::Value) -> String {
    let updated_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    serde_json::json!({
        "version": STORE_VERSION,
        "updatedAt": updated_at,
        "data": data,
    })
    .to_string()
}

/// 原子写：先写 xxx.json.tmp 并落盘，再 rename 覆盖正式文件
/// 任何一步失败都会清掉临时文件，主文件保持原样
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let file_name = path
        .file_name()
        .ok_or_else(|| "数据文件路径非法".to_string())?
        .to_os_string();
    let mut tmp_name = file_name;
    tmp_name.push(".tmp");
    let tmp_path = path.with_file_name(tmp_name);

    {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|error| format!("创建临时文件失败：{error}"))?;
        if let Err(error) = file.write_all(bytes) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("写入临时文件失败：{error}"));
        }
        if let Err(error) = file.sync_all() {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("数据落盘失败：{error}"));
        }
    }

    if let Err(error) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("替换数据文件失败：{error}"));
    }
    Ok(())
}

/// 判断是否是 Windows 盘符绝对路径，且不含上跳片段
fn is_absolute_windows_path(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() < 3 {
        return false;
    }
    if !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' {
        return false;
    }
    if bytes[2] != b'\\' && bytes[2] != b'/' {
        return false;
    }
    !value
        .split(|ch| ch == '\\' || ch == '/')
        .any(|segment| segment == "..")
}

/// 读取某个数据文件
/// 主文件缺失 → 写默认数据；主文件损坏 → 先试 .bak，再退化为留档重建
#[tauri::command]
pub fn store_load(app: tauri::AppHandle, kind: String) -> Result<StoreLoadResult, String> {
    ensure_kind(&kind)?;

    let dir = data_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|error| format!("创建数据目录失败：{error}"))?;

    let path = dir.join(format!("{kind}.json"));
    let bak_path = dir.join(format!("{kind}.json.bak"));

    // 1. 主文件不存在：写默认结构，不算异常
    if !path.exists() {
        let data = build_envelope(default_data(&kind));
        write_atomic(&path, data.as_bytes())?;
        return Ok(StoreLoadResult {
            data,
            recovered: false,
            notice: None,
        });
    }

    // 2. 主文件存在：能解析就直接用
    let raw = fs::read_to_string(&path).map_err(|error| format!("读取数据文件失败：{error}"))?;
    if serde_json::from_str::<serde_json::Value>(&raw).is_ok() {
        return Ok(StoreLoadResult {
            data: raw,
            recovered: false,
            notice: None,
        });
    }

    // 3. 主文件损坏：优先用 .bak 回滚
    if bak_path.exists() {
        if let Ok(bak_raw) = fs::read_to_string(&bak_path) {
            if serde_json::from_str::<serde_json::Value>(&bak_raw).is_ok() {
                write_atomic(&path, bak_raw.as_bytes())?;
                log::warn!("{kind}.json 解析失败，已从 .bak 恢复");
                return Ok(StoreLoadResult {
                    data: bak_raw,
                    recovered: true,
                    notice: Some(format!(
                        "检测到 {kind}.json 异常，已从最近一次备份恢复数据"
                    )),
                });
            }
        }
    }

    // 4. .bak 也不可用：损坏文件改名留档，重建默认数据，绝不删除证据
    let stamp = chrono::Utc::now().timestamp();
    let corrupt_name = format!("{kind}.json.corrupt-{stamp}");
    let corrupt_path = dir.join(&corrupt_name);
    fs::rename(&path, &corrupt_path).map_err(|error| format!("备份损坏文件失败：{error}"))?;

    let data = build_envelope(default_data(&kind));
    write_atomic(&path, data.as_bytes())?;
    log::warn!("{kind}.json 损坏且无可用备份，已留档为 {corrupt_name} 并重置为空");

    Ok(StoreLoadResult {
        data,
        recovered: true,
        notice: Some(format!(
            "{kind}.json 已损坏，原文件已备份为 {corrupt_name}，当前数据已重置"
        )),
    })
}

/// 保存某个数据文件
#[tauri::command]
pub fn store_save(app: tauri::AppHandle, kind: String, json: String) -> Result<(), String> {
    ensure_kind(&kind)?;

    // 必须是合法 JSON，绝不把坏数据写进主文件
    if let Err(error) = serde_json::from_str::<serde_json::Value>(&json) {
        return Err(format!("数据格式非法，已拒绝保存：{error}"));
    }
    if json.len() > MAX_STORE_BYTES {
        return Err("数据体积超过 20MB，已拒绝保存".to_string());
    }

    let dir = data_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|error| format!("创建数据目录失败：{error}"))?;

    let path = dir.join(format!("{kind}.json"));
    let bak_path = dir.join(format!("{kind}.json.bak"));

    // 先留一份上一次成功的备份；备份失败只记日志，不阻断本次保存
    if path.exists() {
        if let Err(error) = fs::copy(&path, &bak_path) {
            log::warn!("备份 {kind}.json 失败：{error}");
        }
    }

    write_atomic(&path, json.as_bytes())
}

/// 打开一个网页链接：只允许 http / https
fn open_url(target: &str) -> Result<(), String> {
    let trimmed = target.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return Err("只允许打开 http 或 https 链接".to_string());
    }
    // 粗略校验必须有主机名，避免把 "https://" 这种半成品丢给系统
    let host = trimmed
        .splitn(2, "://")
        .nth(1)
        .unwrap_or("")
        .split('/')
        .next()
        .unwrap_or("");
    if host.is_empty() {
        return Err("网址格式不正确".to_string());
    }
    open::that(trimmed).map_err(|error| format!("打开链接失败：{error}"))
}

/// 打开本机路径：必须是存在的绝对路径
fn open_path(target: &str) -> Result<(), String> {
    let trimmed = target.trim();
    if !is_absolute_windows_path(trimmed) {
        return Err("只支持形如 D:\\目录 的绝对路径".to_string());
    }
    let path = Path::new(trimmed);
    if !path.exists() {
        return Err(format!("路径不存在：{trimmed}"));
    }
    open::that(path).map_err(|error| format!("打开失败：{error}"))
}

/// 打开快捷入口（网址 / 文件夹 / 文件 / 程序）
/// 这是唯一会触发系统能力的命令，全程不经过 cmd / powershell
#[tauri::command]
pub fn open_target(kind: String, target: String) -> Result<(), String> {
    match kind.as_str() {
        "url" => open_url(&target),
        "folder" | "file" | "app" => open_path(&target),
        other => Err(format!("不支持的入口类型：{other}")),
    }
}

/// 判断绝对路径是否真实存在，供前端在添加入口时提示
#[tauri::command]
pub fn path_exists(path: String) -> bool {
    let trimmed = path.trim();
    if !is_absolute_windows_path(trimmed) {
        return false;
    }
    Path::new(trimmed).exists()
}
