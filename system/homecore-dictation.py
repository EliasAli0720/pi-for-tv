"""The box around the speech engine, which comes from GitHub and PyPI. It runs only here: without network, and it sees nothing of HomeCore.

HomeCore sends the sound (16 kHz, one channel, 16 bit), the answer is the text. No sound only loads the model.
"""
import os
import socketserver
import sys

FOLDER, BOX = sys.argv[1], os.environ['RUNTIME_DIRECTORY'] + '/box'
sys.path.append(f'{FOLDER}/python')
engine = None


def hear(sound):
    global engine
    import numpy
    import sherpa_onnx
    if not engine:
        parts = {p: f'{FOLDER}/{p}.int8.onnx' for p in ('encoder', 'decoder', 'joiner')}
        engine = sherpa_onnx.OfflineRecognizer.from_transducer(**parts, tokens=f'{FOLDER}/tokens.txt', num_threads=3, model_type='nemo_transducer')
    if not sound:
        return ''
    stream = engine.create_stream()
    stream.accept_waveform(16000, numpy.frombuffer(sound, numpy.int16).astype(numpy.float32) / 32768)
    engine.decode_stream(stream)
    return stream.result.text


class Visit(socketserver.StreamRequestHandler):
    def handle(self):
        self.wfile.write(hear(self.rfile.read()).encode())


with socketserver.UnixStreamServer(BOX, Visit) as server:
    os.chmod(BOX, 0o660)
    server.serve_forever()
