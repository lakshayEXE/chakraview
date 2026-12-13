import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

import joblib

from fall_inference import Detector

MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models', 'fall_model.joblib')
PORT = int(os.environ.get('ML_PORT', '8001'))

bundle = joblib.load(MODEL)
detector = Detector(bundle)
info = {key: bundle[key] for key in ('mode', 'hz', 'window_samples', 'hop_samples', 'threshold', 'sklearn_version')}


def plain(value):
    return value.item() if hasattr(value, 'item') else str(value)


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body):
        data = json.dumps(body, default=plain).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == '/health':
            return self.reply(200, {'ok': True, **info})
        self.reply(404, {'error': 'Not found'})

    def do_POST(self):
        if self.path != '/ingest':
            return self.reply(404, {'error': 'Not found'})
        try:
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
            predictions = []
            for sample in body['samples']:
                result = detector.ingest({'band_id': body['band_id'], **sample})
                if result:
                    predictions.append(result)
        except (KeyError, TypeError, ValueError) as err:
            return self.reply(400, {'error': str(err)})
        self.reply(200, {'predictions': predictions})

    def log_message(self, *args):
        pass


if __name__ == '__main__':
    print(f"Fall model ({info['mode']}, {info['hz']} Hz, threshold {info['threshold']}) on http://127.0.0.1:{PORT}", flush=True)
    HTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
