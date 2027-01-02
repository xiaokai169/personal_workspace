//! 应用入口（Rust 侧）
//!
//! 负责：注册插件、注册命令、关窗前让前端把数据落盘
mod store;

use std::time::Duration;

use tauri::{Emitter, Manager, WindowEvent};

/// 启动 Tauri 应用
pub fn run() {
    tauri::Builder::default()
        // 单实例：重复启动时唤起已有窗口，避免两个实例同时写 JSON 互相覆盖
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        // 自动更新：检查 latest.json → 下载签名安装包 → 安装并重启
        .plugin(tauri_plugin_updater::Builder::new().build())
        // 更新装完后重启应用
        .plugin(tauri_plugin_process::init())
        // 系统通知：日程到点 / 每日汇总提醒（Windows 右下角通知）
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // 关窗拦截：前端还有 200ms 防抖内的修改没落盘，先让它写完再关闭
            if let Some(window) = app.get_webview_window("main") {
                let app_handle = app.handle().clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        // 阻止默认关闭，通知前端落盘后自行 destroy
                        api.prevent_close();
                        let handle = app_handle.clone();
                        if let Some(target) = handle.get_webview_window("main") {
                            let _ = target.emit("app://close-requested", ());
                        }
                        // 兜底：前端 3 秒内没关掉窗口就强制销毁，避免窗口关不掉
                        std::thread::spawn(move || {
                            std::thread::sleep(Duration::from_secs(3));
                            if let Some(target) = handle.get_webview_window("main") {
                                let _ = target.destroy();
                            }
                        });
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            store::store_load,
            store::store_save,
            store::open_target,
            store::path_exists
        ])
        .run(tauri::generate_context!())
        .expect("启动 Tauri 应用失败");
}
