/**
 * 前端入口
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { readCachedTheme } from './utils/theme';
import './styles/global.css';

// 首屏先按上次生效的主题渲染，避免暗色用户进登录页时闪一下白
document.documentElement.dataset.theme = readCachedTheme();

const container = document.getElementById('root');
if (!container) {
    throw new Error('找不到根节点 #root，页面结构异常');
}

ReactDOM.createRoot(container).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>,
);
