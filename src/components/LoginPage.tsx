/**
 * 登录 / 注册页
 * 手机、电脑浏览器、桌面端共用
 */
import { useState, type FormEvent } from 'react';
import { getServerUrl, isTauri } from '../api/remote';
import { useSession } from '../store/useSession';

export function LoginPage() {
    const login = useSession((state) => state.login);
    const register = useSession((state) => state.register);
    const clearServer = useSession((state) => state.clearServer);

    const [mode, setMode] = useState<'login' | 'register'>('login');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [inviteCode, setInviteCode] = useState('');
    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();
        if (submitting) {
            return;
        }
        setError('');
        setSubmitting(true);
        const message =
            mode === 'login'
                ? await login(username, password)
                : await register(username, password, inviteCode);
        setSubmitting(false);
        if (message) {
            setError(message);
        }
    };

    return (
        <div className="auth-page">
            <form className="auth-card" onSubmit={handleSubmit}>
                <div className="auth-logo">✨</div>
                <h1 className="auth-title">个人工作台</h1>
                <p className="auth-sub">
                    {mode === 'login'
                        ? '登录后，手机、电脑浏览器、桌面端看到同一份数据'
                        : '创建一个账号，开始使用'}
                </p>

                <label className="auth-field">
                    <span>用户名</span>
                    <input
                        className="input"
                        value={username}
                        autoComplete="username"
                        placeholder="3~32 位字母、数字、下划线或中文"
                        onChange={(event) => setUsername(event.target.value)}
                    />
                </label>

                <label className="auth-field">
                    <span>密码</span>
                    <input
                        className="input"
                        type="password"
                        value={password}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        placeholder="至少 8 位"
                        onChange={(event) => setPassword(event.target.value)}
                    />
                </label>

                {mode === 'register' ? (
                    <label className="auth-field">
                        <span>邀请码</span>
                        <input
                            className="input"
                            value={inviteCode}
                            placeholder="服务器设置了邀请码时才需要填写"
                            onChange={(event) => setInviteCode(event.target.value)}
                        />
                    </label>
                ) : null}

                {error ? <div className="auth-error">{error}</div> : null}

                <button className="btn primary auth-submit" type="submit" disabled={submitting}>
                    {submitting ? '处理中…' : mode === 'login' ? '登录' : '注册并登录'}
                </button>

                <button
                    type="button"
                    className="auth-switch"
                    onClick={() => {
                        setMode(mode === 'login' ? 'register' : 'login');
                        setError('');
                    }}
                >
                    {mode === 'login' ? '还没有账号？去注册' : '已有账号？去登录'}
                </button>

                {isTauri() ? (
                    <div className="auth-server">
                        <span className="auth-server-url" title={getServerUrl()}>
                            服务器：{getServerUrl() || '未设置'}
                        </span>
                        <button type="button" className="auth-server-edit" onClick={() => clearServer()}>
                            修改
                        </button>
                    </div>
                ) : null}
            </form>
        </div>
    );
}
