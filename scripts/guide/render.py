"""장면 그림을 그려 장면별 mp4를 만들고 하나로 잇는다.
쓰는 법: python3 render.py intro.json out/intro final/intro.mp4 [--still 장면id:초 ...]
"""
import json, math, os, re, subprocess, sys
import cairocffi as cairo

src, work, final = sys.argv[1], sys.argv[2], sys.argv[3]
stills = [a.split(':') for a in sys.argv[4:] if ':' in a]
W, H, FPS = 1920, 1080, 30
SHOT_X, SHOT_Y = 48, 118
FONT = 'Noto Sans CJK KR'
BG = (0.043, 0.071, 0.125)
TEAL = (0.176, 0.831, 0.749)
DIM = (0.58, 0.64, 0.74)
WHITE = (0.93, 0.95, 0.98)

script = json.load(open(src, encoding='utf-8'))
timing = {t['id']: t for t in json.load(open(f'{work}/timing.json', encoding='utf-8'))}
scenes = script['scenes']

# 화면 글자: 읽기용 표기를 원래 표기로
SHOW = [('에스에스에이치', 'SSH'), ('티에프티피', 'TFTP'), ('에프티피', 'FTP'), ('관제 피시', '관제 PC'), ('이 피시', '이 PC')]


def show(t):
    for a, b in SHOW:
        t = t.replace(a, b)
    return t


def font(cr, size, bold=False):
    cr.select_font_face(FONT, cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD if bold else cairo.FONT_WEIGHT_NORMAL)
    cr.set_font_size(size)


def wrap(cr, text, width):
    lines, cur = [], ''
    for word in text.split(' '):
        trial = (cur + ' ' + word).strip()
        if cr.text_extents(trial)[4] <= width or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def rrect(cr, x, y, w, h, r):
    cr.new_sub_path()
    cr.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    cr.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    cr.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    cr.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
    cr.close_path()


def text_at(cr, x, y, t, size, color, bold=False):
    font(cr, size, bold)
    cr.set_source_rgb(*color)
    cr.move_to(x, y)
    cr.show_text(t)


def chapter_list(cr, idx):
    """오른쪽 열: 장면 제목 목록(지금 장면 강조)."""
    x0, y = SHOT_X + 1280 + 40, SHOT_Y + 8
    items = [(i, s) for i, s in enumerate(scenes) if s['visual'].startswith('shot')]
    if not items:
        return
    font(cr, 22, True)
    cr.set_source_rgb(*DIM)
    cr.move_to(x0, y + 22)
    cr.show_text('차례')
    y += 52
    step = min(34, (SHOT_Y + 720 - y) / max(1, len(items)))
    for i, s in items:
        cur = i == idx
        head = re.sub(r'^\d+\.\s*', '', s['head'])
        font(cr, 20 if not cur else 21, cur)
        lines = wrap(cr, head, 1920 - x0 - 50)
        t = lines[0] + ('…' if len(lines) > 1 else '')
        if cur:
            cr.set_source_rgba(*TEAL, 0.16)
            rrect(cr, x0 - 12, y - 4, 1920 - x0 - 26, step - 2, 8)
            cr.fill()
            cr.set_source_rgb(*TEAL)
            cr.rectangle(x0 - 12, y - 4, 4, step - 2)
            cr.fill()
        cr.set_source_rgb(*(WHITE if cur else DIM))
        cr.move_to(x0 + 2, y + step * 0.62)
        cr.show_text(t)
        y += step


def subtitle(cr, text):
    if not text:
        return
    font(cr, 36)
    lines = wrap(cr, show(text), W - 220)[:3]
    y = 900 + (3 - len(lines)) * 26
    for ln in lines:
        w = cr.text_extents(ln)[4]
        cr.set_source_rgb(*WHITE)
        cr.move_to((W - w) / 2, y + 36)
        cr.show_text(ln)
        y += 52


def header(cr, s, kind):
    text_at(cr, 52, 58, script['title'].upper() if False else 'NetX  ·  ' + script['title'], 22, TEAL, True)
    if kind != 'title':
        text_at(cr, 52, 98, show(s['head']), 34, WHITE, True)


def draw(s, idx, n_boxes_on, sub, reveal):
    """한 상태의 그림. n_boxes_on: 켜진 강조 상자 수, reveal: 보인 점 수."""
    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H)
    cr = cairo.Context(surf)
    cr.set_source_rgb(*BG)
    cr.paint()
    v = s['visual']
    if v == 'title':
        g = cairo.RadialGradient(W / 2, 430, 50, W / 2, 430, 900)
        g.add_color_stop_rgba(0, *TEAL, 0.18)
        g.add_color_stop_rgba(1, *TEAL, 0)
        cr.set_source(g)
        cr.paint()
        logo = cairo.ImageSurface.create_from_png('/home/claude/netx/public/netx.png')
        sc = 150 / logo.get_width()
        cr.save()
        cr.translate(W / 2 - 75, 210)
        cr.scale(sc, sc)
        cr.set_source_surface(logo, 0, 0)
        cr.paint()
        cr.restore()
        font(cr, 96, True)
        w = cr.text_extents(s['head'])[4]
        text_at(cr, (W - w) / 2, 500, s['head'], 96, WHITE, True)
        font(cr, 40)
        w = cr.text_extents(s['sub'])[4]
        text_at(cr, (W - w) / 2, 580, s['sub'], 40, TEAL)
        subtitle(cr, sub)
    elif v == 'points':
        header(cr, s, v)
        y = 210
        for i, p in enumerate(s['points']):
            on = i < reveal
            cr.set_source_rgba(*TEAL, 0.95 if on else 0.18)
            cr.arc(150, y + 4, 12, 0, 2 * math.pi)
            cr.fill()
            text_at(cr, 190, y + 18, show(p), 48, WHITE if on else (0.25, 0.3, 0.38), on)
            y += 112 if len(s['points']) <= 4 else 108
        subtitle(cr, sub)
    else:
        header(cr, s, v)
        shot = cairo.ImageSurface.create_from_png(f"/home/claude/guide/shots/{v.split(':', 1)[1]}.png")
        # 그림자와 테두리
        cr.set_source_rgba(0, 0, 0, 0.45)
        rrect(cr, SHOT_X + 6, SHOT_Y + 10, 1280, 720, 10)
        cr.fill()
        cr.save()
        rrect(cr, SHOT_X, SHOT_Y, 1280, 720, 10)
        cr.clip()
        cr.set_source_surface(shot, SHOT_X, SHOT_Y)
        cr.paint()
        boxes = s.get('boxes', [])[:n_boxes_on]
        if boxes:
            # 지금 강조하는 상자 밖을 살짝 어둡게
            bx, by, bw, bh = boxes[-1]
            cr.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
            cr.rectangle(SHOT_X, SHOT_Y, 1280, 720)
            rrect(cr, SHOT_X + bx - 6, SHOT_Y + by - 6, bw + 12, bh + 12, 10)
            cr.set_source_rgba(0, 0, 0, 0.38)
            cr.fill()
            cr.set_fill_rule(cairo.FILL_RULE_WINDING)
        cr.restore()
        for k, (bx, by, bw, bh) in enumerate(boxes):
            last = k == len(boxes) - 1
            for wdt, a in ((10, 0.12), (6, 0.25), (3, 1.0)):
                cr.set_line_width(wdt)
                cr.set_source_rgba(*TEAL, a if last else a * 0.35)
                rrect(cr, SHOT_X + bx - 6, SHOT_Y + by - 6, bw + 12, bh + 12, 10)
                cr.stroke()
        cr.set_source_rgba(1, 1, 1, 0.08)
        cr.set_line_width(1.5)
        rrect(cr, SHOT_X, SHOT_Y, 1280, 720, 10)
        cr.stroke()
        chapter_list(cr, idx)
        subtitle(cr, sub)
    return surf


def marks(n, sents, dur):
    """n개 항목(강조 상자·점)이 켜지는 시각. 문장이 넉넉하면 뒤쪽 문장의 시작에 맞추고, 모자라면 고르게."""
    if n == 0:
        return []
    if len(sents) >= n:
        off = len(sents) - n
        return [sents[off + k]['start'] - 0.1 if off + k > 0 else 0.0 for k in range(n)]
    return [dur * k / n * 0.9 for k in range(n)]


def states(s, t):
    """장면을 시간 구간별 상태로 나눈다: [(시작, 끝, 상자 수, 자막, 점 수)]"""
    dur = t['duration']
    sents = t['sentences']
    if s.get('box_at'):
        bm = []
        for a in s['box_at']:
            x = sents[int(a)]
            bm.append(0.0 if a == 0 else x['start'] + (a - int(a)) * (x['end'] - x['start']) - 0.1)
    else:
        bm = marks(len(s.get('boxes', [])), sents, dur)
    pm = marks(len(s.get('points', [])), sents, dur)
    cuts = sorted(set([0.0, dur] + [x['start'] for x in sents] + [x['end'] for x in sents] + bm + pm))
    out = []
    for a, b in zip(cuts, cuts[1:]):
        if b - a < 0.02:
            continue
        mid = (a + b) / 2
        sub = next((x['text'] for x in sents if x['start'] - 0.05 <= mid < x['end'] + 0.27), '')
        out.append((a, b, sum(1 for m in bm if m <= mid), sub, sum(1 for m in pm if m <= mid)))
    return out


os.makedirs(f'{work}/frames', exist_ok=True)
if stills:
    for sid, sec in stills:
        i = next(k for k, s in enumerate(scenes) if s['id'] == sid)
        for a, b, nbx, sub, pts in states(scenes[i], timing[sid]):
            if a <= float(sec) < b:
                draw(scenes[i], i, nbx, sub, pts).write_to_png(f'{work}/still_{sid}_{sec}.png')
    sys.exit(0)

parts = []
for i, s in enumerate(scenes):
    t = timing[s['id']]
    lst = f"{work}/frames/{s['id']}.txt"
    with open(lst, 'w') as f:
        last = None
        for j, (a, b, nbx, sub, pts) in enumerate(states(s, t)):
            png = f"{work}/frames/{s['id']}_{j:02d}.png"
            draw(s, i, nbx, sub, pts).write_to_png(png)
            f.write(f"file '{os.path.abspath(png)}'\nduration {b - a:.3f}\n")
            last = png
        f.write(f"file '{os.path.abspath(last)}'\n")
    tmp = f"{work}/{s['id']}.tmp.mp4"
    dur = t['duration']
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst,
                    '-i', f"{work}/{s['id']}.wav",
                    '-vf', f"fps={FPS},format=yuv420p,fade=t=in:st=0:d=0.3,fade=t=out:st={dur - 0.3:.3f}:d=0.3",
                    '-t', f'{dur:.3f}', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-tune', 'stillimage',
                    '-g', '60', '-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-ac', '1', tmp], check=True)
    os.replace(tmp, f"{work}/{s['id']}.mp4")
    parts.append(f"{work}/{s['id']}.mp4")
    print('scene', s['id'], dur)

with open(f'{work}/parts.txt', 'w') as f:
    for p in parts:
        f.write(f"file '{os.path.abspath(p)}'\n")
os.makedirs(os.path.dirname(final), exist_ok=True)
tmp = final[:-4] + '.tmp.mp4'
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', f'{work}/parts.txt',
                '-c', 'copy', '-movflags', '+faststart', tmp], check=True)
os.replace(tmp, final)
print('done', final)
