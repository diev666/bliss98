from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
from urllib.parse import urlsplit
import webbrowser


ROOT = Path(__file__).resolve().parent.parent
PORTS = (4173, 8080, 8000, 8765, 5500, 5050, 0)


class BlissPreviewHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".wasm": "application/wasm",
        ".wad": "application/octet-stream",
        ".mp3": "audio/mpeg",
        ".wav": "audio/wav",
        ".mp4": "video/mp4",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        parsed = urlsplit(self.path)
        if parsed.path in ("", "/"):
            self.path = "/index.html"
            if parsed.query:
                self.path += "?" + parsed.query
        super().do_GET()

    def do_HEAD(self):
        parsed = urlsplit(self.path)
        if parsed.path in ("", "/"):
            self.path = "/index.html"
            if parsed.query:
                self.path += "?" + parsed.query
        super().do_HEAD()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404, "Not found")
        return None


if __name__ == "__main__":
    server = None
    for port in PORTS:
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), BlissPreviewHandler)
            break
        except OSError as error:
            if port == 0:
                raise
            print(f"Porta {port} indisponível; tentando outra.")

    url = f"http://127.0.0.1:{server.server_address[1]}/mobile-preview.html"
    print(f"BLISS local preview: {url}")
    print("Press Ctrl+C to stop the server.")

    def open_preview():
        try:
            if not webbrowser.open(url, new=2):
                print(f"Abra este endereço no navegador: {url}")
        except Exception:
            print(f"Abra este endereço no navegador: {url}")

    threading.Timer(0.5, open_preview).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
