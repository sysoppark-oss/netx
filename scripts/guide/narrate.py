"""대본(json)의 장면마다 문장 단위로 목소리를 만들고, 장면별 wav와 문장 시간표(timing.json)를 남긴다.
쓰는 법: python3 narrate.py intro.json out/intro [voice]
voice: kss(기본, 지금 작업 공간에서 되는 목소리)
"""
import json, os, re, sys
import numpy as np, soundfile as sf

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
SR = 22050
GAP = 0.28      # 문장 사이 쉼
LEAD = 0.45     # 장면 앞 쉼
TAIL = 0.75     # 장면 뒤 쉼

import sherpa_onnx
d = '/home/claude/tts/vits-mimic3-ko_KO-kss_low/'
tts = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
    vits=sherpa_onnx.OfflineTtsVitsModelConfig(model=d + 'ko_KO-kss_low.onnx', tokens=d + 'tokens.txt', data_dir=d + 'espeak-ng-data'),
    num_threads=2)))


def speak(text):
    a = tts.generate(text, sid=0, speed=0.95)
    x = np.asarray(a.samples, dtype=np.float32)
    if a.sample_rate != SR:
        raise SystemExit('sample rate')
    # 앞뒤 무음 다듬기
    idx = np.where(np.abs(x) > 0.01)[0]
    if len(idx):
        x = x[max(0, idx[0] - 200): idx[-1] + 400]
    return x


def sentences(t):
    parts = re.split(r'(?<=[.?!])\s+', t.strip())
    return [p for p in parts if p]


script = json.load(open(src, encoding='utf-8'))
timing = []
for s in script['scenes']:
    pieces = [np.zeros(int(LEAD * SR), np.float32)]
    t = LEAD
    sent = []
    for line in sentences(s['text']):
        x = speak(line)
        dur = len(x) / SR
        sent.append({'text': line, 'start': round(t, 3), 'end': round(t + dur, 3)})
        pieces += [x, np.zeros(int(GAP * SR), np.float32)]
        t += dur + GAP
    pieces.append(np.zeros(int(TAIL * SR), np.float32))
    wav = np.concatenate(pieces)
    peak = np.max(np.abs(wav)) or 1
    wav = wav / peak * 0.89
    sf.write(f"{out}/{s['id']}.wav", wav, SR)
    timing.append({'id': s['id'], 'duration': round(len(wav) / SR, 3), 'sentences': sent})
    print(s['id'], round(len(wav) / SR, 1))
json.dump(timing, open(f'{out}/timing.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('total', round(sum(x['duration'] for x in timing), 1))
