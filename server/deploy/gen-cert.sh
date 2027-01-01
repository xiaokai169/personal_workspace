#!/usr/bin/env bash
# 生成自签 HTTPS 证书（服务器只有 IP、没有域名时用）
# 用法：sudo bash gen-cert.sh 1.2.3.4
# 生效后浏览器/手机首次访问会提示「连接不安全」，点「高级 → 继续访问」即可

set -euo pipefail

IP="${1:-}"
if [ -z "$IP" ]; then
    echo "用法：extra 参数需要服务器公网 IP，例如： sudo bash gen-cert.sh 1.2.3.4"
    exit 1
fi

CERT_DIR=/etc/nginx/ssl
mkdir -p "$CERT_DIR"

openssl req -x509 -nodes -newkey rsa:2048 -days 3650 \
    -keyout "$CERT_DIR/workbench.key" \
    -out "$CERT_DIR/workbench.crt" \
    -subj "/CN=$IP" \
    -addext "subjectAltName=IP:$IP"

chmod 600 "$CERT_DIR/workbench.key"
chmod 644 "$CERT_DIR/workbench.crt"

echo "证书已生成："
echo "  证书：$CERT_DIR/workbench.crt"
echo "  私钥：$CERT_DIR/workbench.key"
echo "接下来："
echo "  1) 复制 deploy/nginx-https.conf 到 /etc/nginx/conf.d/workbench.conf"
echo "  2) nginx -t && systemctl reload nginx"
