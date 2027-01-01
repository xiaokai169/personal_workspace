/**
 * 服务器地址设置页（仅桌面端会用）
 * 网页版与服务器同源，不需要这一页
 */
import { useState, type FormEvent } from 'react';
import { getServerUrl } from '../api/remote';
import { useSession } from '../store/useSession';

export function ServerSetupPage() {
    const setServer = useSession((state) => state.setServer);
    const [url, setUrl] = useState(getServerUrl());
    const [error, setError] = useState('');

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        const trimmed = url.trim().replace(/\/+$/, '');
        if (!trimmed) {
            setError('请填写服务器地址');
            return;
        }
        if (!/^https?:\/\//i.test(trimmed)) {
            setError('地址要以 http:// 或 https:// 开头，例如 http://1.2.3.4:8787');
            return;
        }
        try {
            new URL(trimmed);
        } catch {
            setError('地址格式不正确');
            return;
        }
        setServer(trimmed);
        // 地址变了需要重新走一遍初始化，直接刷新最省心
        window.location.reload();
    };

    return (
        <div className="auth-page">
            <form className="auth-card" onSubmit={handleSubmit}>
                <div className="auth-logo">🖥️</div>
                <h1 className="auth-title">连接你的服务器</h1>
                <p className="auth-sub">
                    桌面端需要填写部署好的服务端地址，才能和手机、网页端共享同一份数据
                </p>

                <label className="auth-field">
                    <span>服务器地址</span>
                    <input
                        className="input"
                        value={url}
                        placeholder="http://1.2.3.4:8787"
                        onChange={(event) => setUrl(event.target.value)}
                    />
                </label>

                {error ? <div className="auth-error">{error}</div> : null}

                <button className="btn primary auth-submit" type="submit">
                    保存并继续
                </button>
                <p className="auth-hint">保存后会刷新界面，接着进入登录页</p>
            </form>
        </div>
    );
}
