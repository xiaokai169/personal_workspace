/**
 * 内联 SVG 图标
 * 不引图标库，需要什么画什么，避免多一个运行时依赖
 */
import type { ReactNode } from 'react';

export type IconName =
    | 'plus'
    | 'trash'
    | 'edit'
    | 'play'
    | 'pause'
    | 'stop'
    | 'reset'
    | 'link'
    | 'folder'
    | 'file'
    | 'app'
    | 'search'
    | 'pin';

const ICON_PATHS: Record<IconName, ReactNode> = {
    plus: <path d="M12 5v14M5 12h14" />,
    trash: (
        <>
            <path d="M3 6h18" />
            <path d="M8 6V4h8v2" />
            <path d="M6 6l1 14h10l1-14" />
            <path d="M10 11v6M14 11v6" />
        </>
    ),
    edit: (
        <>
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4z" />
        </>
    ),
    play: <path d="M6 4l14 8-14 8z" />,
    pause: <path d="M9 5v14M15 5v14" />,
    stop: <rect x="5" y="5" width="14" height="14" rx="2" />,
    reset: (
        <>
            <path d="M3 12a9 9 0 1 0 3-6.7" />
            <path d="M3 4v5h5" />
        </>
    ),
    link: (
        <>
            <path d="M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1" />
            <path d="M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1" />
        </>
    ),
    folder: <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />,
    file: (
        <>
            <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" />
            <path d="M14 3v5h5" />
        </>
    ),
    app: (
        <>
            <rect x="4" y="4" width="6" height="6" rx="1" />
            <rect x="14" y="4" width="6" height="6" rx="1" />
            <rect x="4" y="14" width="6" height="6" rx="1" />
            <rect x="14" y="14" width="6" height="6" rx="1" />
        </>
    ),
    search: (
        <>
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
        </>
    ),
    pin: (
        <>
            <path d="M12 17v5" />
            <path d="M9 3h6l-1 6 3 3H7l3-3z" />
        </>
    ),
};

interface IconProps {
    name: IconName;
    size?: number;
    /** 实心图标（播放）用 fill，其余用描边 */
    filled?: boolean;
}

export function Icon({ name, size = 16, filled = false }: IconProps) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill={filled ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {ICON_PATHS[name]}
        </svg>
    );
}
