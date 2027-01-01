/**
 * 登录态
 * 桌面端首次需要先填服务器地址；浏览器端与页面同源，无需配置
 * 登录成功后令牌存 localStorage，用户信息也缓存一份，保证断网时仍能进入界面用本地缓存数据
 */
import { create } from 'zustand';
import {
    ApiFailure,
    apiLogin,
    apiLogout,
    apiMe,
    apiRegister,
    clearServerUrl,
    clearToken,
    getServerUrl,
    getToken,
    isTauri,
    setServerUrl,
    setToken,
    type SessionUser,
} from '../api/remote';
import { setCacheUser } from '../api/store';

const USER_KEY = 'wb.user';

function readCachedUser(): SessionUser | null {
    try {
        const raw = localStorage.getItem(USER_KEY);
        if (!raw) {
            return null;
        }
        const parsed = JSON.parse(raw) as Partial<SessionUser>;
        if (typeof parsed.id === 'string' && typeof parsed.username === 'string') {
            return { id: parsed.id, username: parsed.username };
        }
        return null;
    } catch {
        return null;
    }
}

function saveCachedUser(user: SessionUser): void {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearCachedUser(): void {
    localStorage.removeItem(USER_KEY);
}

interface SessionState {
    /** 初始化是否完成 */
    ready: boolean;
    user: SessionUser | null;
    /** 桌面端还没填服务器地址 */
    needServer: boolean;
    /** 最近一次与服务器通信是否成功 */
    online: boolean;

    init: () => Promise<void>;
    setServer: (url: string) => void;
    /** 清掉已保存的服务器地址，回到配置页（桌面端更换服务器用） */
    clearServer: () => void;
    login: (username: string, password: string) => Promise<string | null>;
    register: (username: string, password: string, inviteCode: string) => Promise<string | null>;
    logout: () => Promise<void>;
    /** 收到 401 时的统一处理：清令牌并回到登录页 */
    handleUnauthorized: () => void;
    setOnline: (online: boolean) => void;
}

export const useSession = create<SessionState>((set, get) => ({
    ready: false,
    user: null,
    needServer: false,
    online: true,

    init: async () => {
        // 桌面端没配服务器地址 → 先去配置页
        if (isTauri() && !getServerUrl()) {
            set({ ready: true, needServer: true, user: null });
            return;
        }

        const token = getToken();
        const cachedUser = readCachedUser();
        if (!token || !cachedUser) {
            set({ ready: true, user: null, needServer: false });
            return;
        }

        // 先用缓存的用户进入界面，保证断网也能用
        setCacheUser(cachedUser.id);
        set({ ready: true, user: cachedUser, needServer: false, online: true });

        // 后台校验令牌是否仍然有效
        try {
            const result = await apiMe();
            if (result.user.username !== cachedUser.username) {
                saveCachedUser(result.user);
                set({ user: result.user });
            }
            set({ online: true });
        } catch (error) {
            if (error instanceof ApiFailure) {
                if (error.status === 401) {
                    clearToken();
                    clearCachedUser();
                    set({ user: null, online: true });
                    return;
                }
                // 网络问题：保持离线可用
                set({ online: false });
            }
        }
    },

    setServer: (url: string) => {
        setServerUrl(url);
        set({ needServer: false });
    },

    clearServer: () => {
        clearServerUrl();
        set({ needServer: true });
    },

    login: async (username, password) => {
        try {
            const result = await apiLogin(username.trim(), password);
            setToken(result.token);
            saveCachedUser(result.user);
            setCacheUser(result.user.id);
            set({ user: result.user, online: true, needServer: false });
            return null;
        } catch (error) {
            if (error instanceof ApiFailure) {
                return error.status === 0 ? '连不上服务器，请检查地址和网络' : error.message;
            }
            return '登录失败，请稍后重试';
        }
    },

    register: async (username, password, inviteCode) => {
        try {
            const result = await apiRegister(username.trim(), password, inviteCode.trim());
            setToken(result.token);
            saveCachedUser(result.user);
            setCacheUser(result.user.id);
            set({ user: result.user, online: true, needServer: false });
            return null;
        } catch (error) {
            if (error instanceof ApiFailure) {
                return error.status === 0 ? '连不上服务器，请检查地址和网络' : error.message;
            }
            return '注册失败，请稍后重试';
        }
    },

    logout: async () => {
        try {
            await apiLogout();
        } catch {
            // 服务器不可达也照样退出
        }
        clearToken();
        clearCachedUser();
        set({ user: null });
    },

    handleUnauthorized: () => {
        clearToken();
        clearCachedUser();
        set({ user: null });
    },

    setOnline: (online: boolean) => {
        if (get().online !== online) {
            set({ online });
        }
    },
}));
