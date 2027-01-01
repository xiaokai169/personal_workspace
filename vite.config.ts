import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Vite 构建配置
 * 端口与 src-tauri/tauri.conf.json 里的 devUrl 必须保持一致
 */
export default defineConfig({
    plugins: [react()],
    // 清屏会遮住 Tauri 的编译输出，关闭
    clearScreen: false,
    server: {
        host: '127.0.0.1',
        port: 5173,
        // 端口被占用时直接报错，而不是悄悄换端口导致 Tauri 连不上
        strictPort: true,
        watch: {
            // 忽略 Rust 侧源码目录，避免重复触发前端热更
            ignored: ['**/src-tauri/**'],
        },
    },
    build: {
        // WebView2 基于较新的 Chromium，可以放心用较新语法
        target: 'chrome110',
        outDir: 'dist',
        emptyOutDir: true,
    },
});
