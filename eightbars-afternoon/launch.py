"""Run the game on localhost and optionally open it in the default browser."""
import argparse
import errno
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Timer
from urllib.error import URLError
from urllib.request import urlopen
import webbrowser

ROOT = Path(__file__).resolve().parent


def already_serving_game(url):
    try:
        with urlopen(url, timeout=1) as response:
            return b'./src/game.js' in response.read(12000)
    except (OSError, URLError):
        return False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8772)
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error('port must be between 0 and 65535')
    handler = partial(SimpleHTTPRequestHandler, directory=ROOT)
    requested_url = f'http://127.0.0.1:{args.port}/'
    if args.port and already_serving_game(requested_url):
        print(f'Game is already open at {requested_url}', flush=True)
        if not args.no_browser:
            webbrowser.open(requested_url)
        return
    try:
        server = ThreadingHTTPServer(('127.0.0.1', args.port), handler)
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE and getattr(exc, 'winerror', None) != 10048:
            raise
        if not already_serving_game(requested_url):
            parser.exit(1, f'Port {args.port} is in use. Choose another with --port.\n')
        print(f'Game is already open at {requested_url}', flush=True)
        if not args.no_browser:
            webbrowser.open(requested_url)
        return
    with server:
        url = f'http://127.0.0.1:{server.server_port}/'
        print(f'Open {url}  |  Press Ctrl+C to stop.', flush=True)
        if not args.no_browser:
            timer = Timer(.20, webbrowser.open, args=(url,))
            timer.daemon = True
            timer.start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
