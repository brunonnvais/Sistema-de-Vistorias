#!/usr/bin/env python3
"""
servir-local.py — Serve o app de vistorias para desenvolvimento local.

O app aberto por aqui usa o Supabase LOCAL (Docker): o js/supabase-config.js
escolhe o backend pelo endereço, e localhost/IPs internos vão para a cópia
local. Nada é gravado no sistema online que a equipe usa.

Uso (na raiz do repositório):
    python tools/servir-local.py          # porta 5500
    python tools/servir-local.py 8090     # outra porta

Antes: abrir o Docker Desktop e rodar `supabase start -x vector,logflare`.
"""
import functools
import http.server
import os
import socket
import socketserver
import sys

PORTA = int(sys.argv[1]) if len(sys.argv) > 1 else 5500
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    # No Windows o registro pode mapear .js como text/plain, e o service
    # worker só registra com um MIME de JavaScript.
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'application/javascript',
        '.json': 'application/json',
        '.webmanifest': 'application/manifest+json',
        '.svg': 'image/svg+xml',
        '.css': 'text/css',
        '.html': 'text/html; charset=utf-8',
    }

    def end_headers(self):
        # Sem cache: cada alteração aparece no próximo recarregamento.
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, formato, *args):
        pass  # sem log de cada requisição; erros continuam aparecendo


def ip_da_rede():
    """IP desta máquina na rede local (para abrir o app pelo celular)."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('10.255.255.255', 1))  # não envia nada; só escolhe a interface
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return None


if __name__ == '__main__':
    socketserver.TCPServer.allow_reuse_address = True
    handler = functools.partial(Handler, directory=RAIZ)
    with socketserver.ThreadingTCPServer(('0.0.0.0', PORTA), handler) as servidor:
        print('App de vistorias — AMBIENTE LOCAL (Supabase local, dados de teste)')
        print(f'  neste computador : http://localhost:{PORTA}')
        ip = ip_da_rede()
        if ip:
            print(f'  celular na rede  : http://{ip}:{PORTA}  (mesma rede Wi-Fi)')
        print('Ctrl+C para parar.', flush=True)
        try:
            servidor.serve_forever()
        except KeyboardInterrupt:
            print('\nServidor parado.')
