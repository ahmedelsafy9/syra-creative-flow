# Generates pilot-v3: a whiteboard pilot where the stock hand draws, writes or paints every element.
import json, os, re, shutil, sys

P = sys.argv[1]  # project dir
NM = os.path.join(P, 'node_modules')
CAST = r'E:\Hand\audio target_motion_v2\src\sketches\cast'
words = json.load(open(os.path.join(P, 'audio', 'words.json'), encoding='utf8'))
words = words['words'] if isinstance(words, dict) else words
W = lambda i: words[i]['start']

def wj(rel, obj):
    f = os.path.join(P, rel)
    os.makedirs(os.path.dirname(f), exist_ok=True)
    open(f, 'w', encoding='utf8').write(json.dumps(obj, ensure_ascii=False, indent=2))

def wt(rel, txt):
    f = os.path.join(P, rel)
    os.makedirs(os.path.dirname(f), exist_ok=True)
    open(f, 'w', encoding='utf8').write(txt)

# ------------------------------------------------------------------ style: made for this video
wj('src/styles/kraft-vermilion.json', {
    'name': 'kraft-vermilion',
    'origin': 'this-video',
    'description': 'Brown kraft paper, espresso ink, vermilion for harm, indigo for the manager, mustard for light; Lalezar poster lettering and Aref Ruqaa handwriting.',
    'theme': {
        'bg': '#C9A97C',
        'palette': {
            'text': '#2B1D14', 'muted': '#7A5E43', 'surface': '#EBDBBD', 'bg': '#C9A97C', 'stroke': '#B08F64',
            'accent-0': '#C8381F', 'accent-1': '#24357A', 'accent-2': '#E0A526', 'accent-3': '#3F6B4A', 'accent-4': '#F3E6CB',
        },
        'lineWidth': 6, 'wobble': 1.8, 'wobbleScale': 110, 'drawSpeed': 1300, 'writeSpeed': 1000,
        'paper': 'plain', 'paperLine': '#B9976A', 'strokeFont': 'hand',
        'displayFont': 'Lalezar', 'arabicFont': 'Aref Ruqaa', 'hand': 'stock',
    },
    'direction': {
        'surface': 'kraft wrapping paper with its fibre showing (paper texture, multiply)',
        'line': 'espresso-brown marker, 6 px, slightly loose',
        'colour': 'vermilion = harm and fear; indigo = the manager and his decisions; bottle green = growth; mustard only as a highlight',
        'typography': 'Lalezar for the words that hit (titles, the key noun); Aref Ruqaa for labels, as if written in the margin',
        'texture': 'paper fibre + light grain; no gradients, no glow: everything looks put down by a marker or a brush',
        'stock': 'Open Peeps characters and Tabler icons drawn as line art; Fluent Emoji pictures traced by the pen, then painted in, in their own colours',
    },
})

# ------------------------------------------------------------------ stock line art (Tabler icons, MIT): original geometry, ink colour
def tabler(name, out, color='var(--text)', sw=1.6):
    s = open(os.path.join(NM, '@tabler', 'icons', 'icons', 'outline', name + '.svg'), encoding='utf8').read()
    s = re.sub(r'<path stroke="none" d="M0 0h24v24H0z" fill="none"\s*/>', '', s)
    s = re.sub(r'\s(width|height|class)="[^"]*"', '', s)
    s = s.replace('stroke="currentColor"', f'stroke="{color}"')
    s = re.sub(r'stroke-width="[^"]*"', f'stroke-width="{sw}"', s)
    wt(f'src/sketches/{out}.svg', s)

tabler('users', 'icons/users', sw=1.0)
tabler('eye-off', 'icons/eye_off', 'var(--accent-1)', 1.3)
tabler('user-x', 'icons/user_x', 'var(--accent-1)', 1.3)
tabler('trending-up', 'icons/trending_up', 'var(--accent-3)', 2.0)

# ------------------------------------------------------------------ stock pictures (Fluent Emoji Flat, MIT): painted in by the pen
fl = json.load(open(os.path.join(NM, '@iconify-json', 'fluent-emoji-flat', 'icons.json'), encoding='utf8'))
for name in ['seedling', 'megaphone', 'fearful-face', 'chart-decreasing']:
    ic = fl['icons'][name]
    w, h = ic.get('width', fl.get('width', 32)), ic.get('height', fl.get('height', 32))
    wt(f'assets/stock/{name}.svg', f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="512" height="512">{ic["body"]}</svg>')

# ------------------------------------------------------------------ stock characters (Open Peeps, CC0) as prepared line art
for n in ['boss_serious', 'nour_fear', 'karim_fear', 'sami_fear', 'boss_suspicious', 'karim_concerned']:
    shutil.copy(os.path.join(CAST, n + '.svg'), os.path.join(P, 'src', 'sketches', 'cast', n + '.svg')) if os.path.isdir(os.path.join(P, 'src', 'sketches', 'cast')) else (os.makedirs(os.path.join(P, 'src', 'sketches', 'cast'), exist_ok=True), shutil.copy(os.path.join(CAST, n + '.svg'), os.path.join(P, 'src', 'sketches', 'cast', n + '.svg')))

# ------------------------------------------------------------------ own drawings (centre-line, in drawing order)
HEAD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" fill="none" stroke="{c}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round">'
wt('src/sketches/press_arrows.svg', HEAD.format(w=440, h=120, c='var(--accent-0)', sw=9) + '''
  <path d="M80 8 L80 92"/><path d="M52 66 L80 100 L108 66"/>
  <path d="M220 4 L220 100"/><path d="M190 74 L220 112 L250 74"/>
  <path d="M360 8 L360 92"/><path d="M332 66 L360 100 L388 66"/>
</svg>''')
wt('src/sketches/curve_arrow.svg', HEAD.format(w=460, h=140, c='var(--accent-1)', sw=8) + '''
  <path d="M440 30 C340 120 160 130 30 74"/>
  <path d="M74 40 L26 72 L78 104"/>
</svg>''')
wt('src/sketches/tension.svg', HEAD.format(w=900, h=300, c='var(--accent-0)', sw=7) + '''
  <path d="M20 60 L60 20 L95 62 L130 22 L165 64"/>
  <path d="M735 64 L770 22 L805 62 L840 20 L880 60"/>
  <path d="M40 250 L80 210 L115 252 L150 212"/>
  <path d="M750 212 L785 252 L820 210 L860 250"/>
  <path d="M450 290 L450 262" stroke="var(--text)"/><path d="M420 284 L432 258" stroke="var(--text)"/><path d="M480 284 L468 258" stroke="var(--text)"/>
</svg>''')
wt('src/sketches/cross.svg', HEAD.format(w=300, h=300, c='var(--accent-0)', sw=16) + '''
  <path d="M40 40 C120 120 190 190 262 262"/>
  <path d="M262 40 C190 112 116 186 40 262"/>
</svg>''')
wt('src/sketches/bridge.svg', HEAD.format(w=1500, h=520, c='var(--text)', sw=7) + '''
  <g>
    <path data-wash d="M0 250 L330 250 L380 300 L360 380 L410 450 L390 520 L0 520 Z" fill="var(--muted)" fill-opacity="0.55" stroke="none"/>
    <path d="M0 250 L330 250 L380 300 L360 380 L410 450 L390 520"/>
    <path d="M60 300 L140 330 M200 360 L260 390 M90 430 L170 450"/>
  </g>
  <g>
    <path data-wash d="M1500 250 L1170 250 L1120 300 L1140 380 L1090 450 L1110 520 L1500 520 Z" fill="var(--muted)" fill-opacity="0.55" stroke="none"/>
    <path d="M1500 250 L1170 250 L1120 300 L1140 380 L1090 450 L1110 520"/>
    <path d="M1440 300 L1360 330 M1300 360 L1240 390 M1410 430 L1330 450"/>
  </g>
  <g>
    <path d="M330 250 C420 262 520 280 610 300"/>
    <path d="M1170 250 C1080 262 980 280 890 300"/>
    <path d="M380 236 L380 266 M440 244 L440 276 M500 254 L500 288 M560 264 L560 298"/>
    <path d="M1120 236 L1120 266 M1060 244 L1060 276 M1000 254 L1000 288 M940 264 L940 298"/>
    <path d="M610 300 L640 380 M890 300 L860 372" stroke="var(--accent-0)"/>
  </g>
</svg>''')

# ------------------------------------------------------------------ the plan
SC = [
    dict(id='w1_fear', start=0.0, end=5.62, words=(0, 16), treatment='hand-drawn: icon line art + painted stock picture + handwriting',
         narration='قبل ما نعرف مع بعض إيه أسباب الخوف اللي بيسيطر على الموظفين وبيهدد نجاح أي مشروع',
         objective='Fear sits on top of the team and threatens the project: the team (right), الخوف written above them, arrows pressing down; a seedling for the project (left).',
         camera='static', transition='none'),
    dict(id='w2_question', start=5.62, end=8.9, words=(17, 24), treatment='written words: the question written word by word',
         narration='تعالى نعرف سوا إيه هو الخوف في بيئة العمل',
         objective='A clean sheet: the question written by the hand word by word as it is spoken, الخوف larger and in vermilion.',
         camera='slow push-in', transition='slide-left'),
    dict(id='w3_source', beat=27, start=8.9, end=16.1, words=(25, 38), treatment='hand-drawn cause and effect: label card, manager, arrow, team',
         narration='ببساطة هو نتاج طبيعي لشوية ممارسات سلبية بيقوم بيها المدير في علاقته بموظفين شركته',
         objective='Read right to left: the manager (right) with his negative practices (a card above), an indigo arrow to the frightened team (left).',
         camera='slow drift right to left', transition='slide-up'),
    dict(id='w4_examples', beat=42, start=16.1, end=31.9, words=(39, 70), treatment='three illustrated cards, the camera visits each as it is drawn',
         narration='الممارسات دي لها أمثلة كثيرة، زي مثلاً عدم حصول المدير على معلومات كافية حول أداء الموظف والعوائق اللي بيواجهها عدم إشراك الموظفين في اتخاذ القرارات أو توجيه انتقادات للموظفين قدام بعضهم البعض',
         objective='Three cards painted in right to left, one per practice, each with a stock picture or icon drawn by the hand and a written label; the camera moves to each card while it is drawn and pulls back to show all three.',
         camera='travel card to card, then pull back', transition='slide-left', key=True,
         concepts=[
             dict(idea='Three cards on the sheet, one per practice (eye-off icon, user-x icon, a megaphone picture), the camera visiting each as the hand draws it, then all three together.', scores=[5, 4, 4, 4, 5, 5, 4, 5, 3], chosen=True,
                  why='Each example gets its own drawn picture on its words, the camera travel keeps a 16 s list alive, and the pull-back shows the three as one pattern.'),
             dict(idea='A single office scene where the three practices happen one after another to the same employee.', scores=[4, 4, 4, 3, 4, 3, 4, 4, 2]),
             dict(idea='A written checklist of the three practices, each ticked in vermilion.', scores=[4, 2, 2, 1, 5, 5, 2, 4, 5]),
         ]),
    dict(id='w5_climate', start=31.9, end=39.0, words=(71, 84), treatment='painted stock pictures + handwriting: the climate and its cost',
         narration='كل ده هيخلق جو متوتر وبالتالي هيجي الخوف اللي هيؤثر على الإنتاج بشكل سلبي',
         objective='جو متوتر written big with tension marks around it, a frightened face painted in under it (right), a falling chart painted in on the left with الإنتاج written under it.',
         camera='push-in toward the chart', transition='fade'),
    dict(id='w6_bridge', start=39.0, end=46.0, words=(85, 98), treatment='hand-drawn metaphor: the broken bridge between the two sides',
         narration='ومش هيحصل أي تطوير لإن الاحترام والثقة مفقودين بين الطرفين سواء المدير أو الموظف',
         objective='A growth arrow crossed out (top right), then two cliffs and a bridge broken in the middle: الاحترام and الثقة written on the broken halves, the manager on the right cliff, the employee on the left.',
         camera='starts close on the growth arrow, pulls back to the bridge', transition='slide-up', key=True,
         concepts=[
             dict(idea='A bridge broken in the middle between two cliffs: respect and trust are the missing planks; the manager and the employee stand on either side.', scores=[5, 4, 5, 5, 5, 4, 4, 5, 3], chosen=True,
                  why='"بين الطرفين" is literally a gap between two sides; the broken bridge shows that both lose, which is the closing message.'),
             dict(idea='A handshake that does not meet, the hands frozen apart.', scores=[4, 3, 4, 4, 4, 4, 3, 4, 3]),
             dict(idea='Two empty jars labelled respect and trust.', scores=[4, 3, 2, 3, 4, 5, 2, 3, 4]),
         ]),
]
SCORE_KEYS = ['clarity', 'originality', 'impact', 'metaphor', 'relevance', 'feasibility', 'complexity', 'consistency', 'effort']
AUDIO_DUR = 44.8

sb = {
    'version': 1,
    'title': 'Whiteboard pilot v3: where fear at work comes from',
    'style': 'kraft-vermilion',
    'hand': 'stock',
    'canvas': {'width': 1920, 'height': 1080, 'fps': 30},
    'audio': {'narration': 'audio/narration.wav', 'duration': AUDIO_DUR, 'tail': 0.7},
    'direction': {
        'message': "Fear at work is the natural product of the manager's own practices, and it costs the company its output, its growth and the trust between both sides.",
        'metaphor': 'Cause and effect drawn on one sheet of kraft paper: practices -> fear -> a falling chart -> a broken bridge between manager and employee.',
        'palette': 'kraft paper and espresso ink; vermilion = harm and fear; indigo = the manager and his decisions; bottle green = growth.',
        'recurring': 'The same Open Peeps manager and team; vermilion for every mark of harm; Lalezar for the words that hit.',
        'identity': 'A whiteboard on kraft paper: the stock hand with its pen draws, writes or paints every single element, stock pictures included.',
    },
    'scenes': [],
}
for s in SC:
    e = {k: s[k] for k in ['id', 'start', 'end', 'narration', 'treatment', 'objective']}
    e.update(composition=s['objective'], camera=s['camera'], sequence='see motion blueprint', transition=s['transition'], beats=[{'id': 'start', 'word': s.get('beat', s['words'][0])}])
    if s.get('key'):
        e['key'] = True
        e['concepts'] = []
        for c in s['concepts']:
            cc = {'idea': c['idea'], 'scores': dict(zip(SCORE_KEYS, c['scores']))}
            if c.get('chosen'):
                cc['chosen'] = True
                cc['why'] = c['why']
            e['concepts'].append(cc)
    sb['scenes'].append(e)
wj('src/storyboard.json', sb)

segs = []
prev = -1
for s in SC:
    w0 = prev + 1
    w1 = s['words'][1]
    segs.append({'id': s['id'], 'words': [w0, w1], 'text': ' '.join(words[i].get('word', words[i].get('text', '')) for i in range(w0, w1 + 1)), 'scene': s['id'], 'treatment': s['treatment']})
    prev = w1
wj('src/visual_narrative.json', {'version': 1, 'source': 'audio/words.json', 'objective': sb['direction']['message'], 'segments': segs})

FX = [{'type': 'paper', 'opacity': 0.55, 'blend': 'multiply'}, {'type': 'grain', 'opacity': 0.05}, {'type': 'vignette', 'strength': 0.22, 'color': '#3A2614'}]
T = 'kraft-vermilion'
def wd(i, **k):
    r = {'word': i}
    r.update(k)
    return r
def ev(t, target, action, **k):
    r = {'time': t, 'target': target, 'action': action}
    r.update(k)
    return r
def hw(id, text, x, y, size, font='Aref Ruqaa', color='var(--text)', weight=700, **k):
    r = {'id': id, 'type': 'handwrite', 'text': text, 'x': x, 'y': y, 'size': size, 'font': font, 'fontWeight': weight, 'color': color, 'align': 'center', 'dir': 'rtl'}
    r.update(k)
    return r
def sk(id, svg, x, y, w, **k):
    r = {'id': id, 'type': 'sketch', 'svg': svg, 'x': x, 'y': y, 'width': w}
    r.update(k)
    return r
def im(id, src, x, y, w, h, **k):
    r = {'id': id, 'type': 'image', 'src': src, 'x': x, 'y': y, 'width': w, 'height': h, 'trace': True}
    r.update(k)
    return r

D, M = {}, {}
# 1 ------------------------------------------------------------- fear sits on the team
D['w1_fear'] = dict(family='line-drawing', keyframe=5.3, layers=[
    sk('crowd', 'icons/users.svg', 1130, 420, 520),
    hw('fear_word', 'الخوف', 1390, 330, 170, font='Lalezar', color='var(--accent-0)', weight=400),
    sk('press', 'press_arrows.svg', 1170, 352, 440),
    im('seed', 'assets/stock/seedling.svg', 330, 400, 330, 330),
    hw('project_word', 'مشروع', 495, 840, 88),
])
M['w1_fear'] = dict(events=[
    ev(wd(0), 'crowd', 'draw', duration=1.1),
    ev(wd(7, lead=0.1), 'fear_word', 'write'),
    ev(wd(9), 'press', 'draw', duration=0.45),
    ev(wd(12), 'seed', 'paint', duration=0.45, traceDuration=0.45),
    ev(wd(15, lead=0.05), 'project_word', 'write'),
], camera=[])
# 2 ------------------------------------------------------------- the question
D['w2_question'] = dict(family='written-words', keyframe=8.6, layers=[
    {'id': 'question', 'type': 'kinetic', 'text': 'نعرف سوا إيه هو الخوف في بيئة العمل', 'x': 260, 'y': 330, 'width': 1400, 'height': 420, 'size': 128,
     'font': 'Lalezar', 'fontWeight': 400, 'color': 'var(--text)', 'dir': 'rtl', 'maxWidth': 1700, 'breaks': [5], 'lineHeight': 1.45, 'emphasis': {'الخوف': {'color': 'var(--accent-0)', 'scale': 1.3}}},
])
M['w2_question'] = dict(transition_in={'type': 'slide-left', 'duration': 0.6}, events=[
    ev(wd(17), 'question', 'type', sync=[17, 24], duration=0.24),
], camera=[{'time': 5.62, 'duration': 3.2, 'zoom': 1.06, 'easing': 'inOutSine'}])
# 3 ------------------------------------------------------------- the source: the manager's practices
D['w3_source'] = dict(family='line-drawing', keyframe=15.5, layers=[
    hw('natural', 'نتاج طبيعي', 1520, 190, 70, color='var(--accent-1)'),
    {'id': 'card', 'type': 'rect', 'x': 1170, 'y': 250, 'width': 560, 'height': 150, 'fill': 'var(--accent-4)', 'radius': 14, 'stroke': 'var(--text)', 'lineWidth': 4},
    hw('practices', 'ممارسات سلبية', 1450, 355, 84, font='Lalezar', color='var(--accent-0)', weight=400),
    sk('boss', 'cast/boss_serious.svg', 1330, 450, 280),
    sk('arrow', 'curve_arrow.svg', 790, 580, 460),
    sk('nour', 'cast/nour_fear.svg', 520, 530, 200),
    sk('karim', 'cast/karim_fear.svg', 280, 545, 200),
])
M['w3_source'] = dict(transition_in={'type': 'slide-up', 'duration': 0.6}, events=[
    ev(wd(27), 'natural', 'write'),
    ev(wd(29), 'card', 'paint', duration=0.4),
    ev(wd(30), 'practices', 'write'),
    ev(wd(31), 'boss', 'draw', duration=1.45),
    ev(wd(34, offset=0.3), 'arrow', 'draw', duration=0.35),
    ev(wd(36), 'nour', 'draw', duration=0.95),
    ev(wd(38, lead=0.2), 'karim', 'draw', duration=0.95),
], camera=[{'time': 8.9, 'duration': 7.1, 'x': 900, 'zoom': 1.04, 'easing': 'inOutSine'}])
# 4 ------------------------------------------------------------- three examples
cards = [(1290, 'A'), (700, 'B'), (110, 'C')]
L4 = [hw('examples', 'أمثلة كثيرة', 960, 205, 96, font='Lalezar', color='var(--text)', weight=400)]
for x, k in cards:
    L4.append({'id': f'card{k}', 'type': 'rect', 'x': x, 'y': 275, 'width': 520, 'height': 640, 'fill': 'var(--accent-4)', 'radius': 18, 'stroke': 'var(--text)', 'lineWidth': 4})
L4 += [
    sk('eye', 'icons/eye_off.svg', 1400, 325, 300),
    hw('labelA', 'معلومات ناقصة', 1550, 725, 72),
    hw('subA', 'الأداء؟ العوائق؟', 1550, 845, 54, color='var(--muted)'),
    sk('userx', 'icons/user_x.svg', 810, 325, 300),
    hw('labelB', 'بعيد عن القرار', 960, 725, 72),
    im('mega', 'assets/stock/megaphone.svg', 210, 315, 320, 320),
    hw('labelC', 'نقد قدام الكل', 370, 725, 72, color='var(--accent-0)'),
]
D['w4_examples'] = dict(family='mixed', keyframe=31.6, layers=L4)
M['w4_examples'] = dict(transition_in={'type': 'slide-left', 'duration': 0.6}, events=[
    ev(wd(42), 'examples', 'write'),
    ev(wd(46), 'cardA', 'paint', duration=0.45),
    ev(wd(48), 'eye', 'draw', duration=0.6),
    ev(wd(50), 'labelA', 'write'),
    ev(wd(53), 'subA', 'write'),
    ev(wd(58), 'cardB', 'paint', duration=0.45),
    ev(wd(59, offset=0.1), 'userx', 'draw', duration=0.6),
    ev(wd(62), 'labelB', 'write'),
    ev(wd(64), 'cardC', 'paint', duration=0.45),
    ev(wd(65, offset=0.1), 'mega', 'paint', duration=0.5, traceDuration=0.55),
    ev(wd(68), 'labelC', 'write'),
], camera=[
    {'time': wd(46, lead=0.5), 'duration': 1.0, 'x': 1550, 'y': 615, 'zoom': 1.42},
    {'time': wd(58, lead=0.6), 'duration': 1.0, 'x': 960, 'y': 615, 'zoom': 1.42},
    {'time': wd(64, lead=0.6), 'duration': 1.0, 'x': 370, 'y': 615, 'zoom': 1.42},
    {'time': wd(69), 'duration': 0.9, 'x': 960, 'y': 540, 'zoom': 1.0},
])
# 5 ------------------------------------------------------------- the climate and its cost
D['w5_climate'] = dict(family='painted-pictures', keyframe=38.3, layers=[
    hw('tense', 'جو متوتر', 1380, 300, 140, font='Lalezar', color='var(--accent-0)', weight=400),
    sk('tension', 'tension.svg', 930, 120, 900),
    im('face', 'assets/stock/fearful-face.svg', 1250, 450, 260, 260),
    im('chart', 'assets/stock/chart-decreasing.svg', 370, 300, 330, 330),
    hw('output', 'الإنتاج', 535, 760, 90, color='var(--text)'),
])
M['w5_climate'] = dict(transition_in={'type': 'fade', 'duration': 0.5}, events=[
    ev(wd(74, lead=0.1), 'tense', 'write'),
    ev(wd(75, offset=0.25), 'tension', 'draw', duration=0.95),
    ev(wd(78), 'face', 'paint', duration=0.4, traceDuration=0.85),
    ev(wd(82), 'output', 'write'),
    ev(wd(82, offset=0.5), 'chart', 'paint', duration=0.4, traceDuration=1.15),
], camera=[{'time': wd(82, lead=0.3), 'duration': 2.0, 'x': 900, 'y': 530, 'zoom': 1.05}])
# 6 ------------------------------------------------------------- the broken bridge
D['w6_bridge'] = dict(family='line-drawing', keyframe=45.2, layers=[
    sk('growth', 'icons/trending_up.svg', 1520, 70, 260),
    sk('nogrowth', 'cross.svg', 1520, 70, 260),
    hw('values', 'الاحترام والثقة', 960, 330, 110, font='Lalezar', color='var(--text)', weight=400),
    sk('bridge', 'bridge.svg', 210, 470, 1500),
    sk('boss2', 'cast/boss_suspicious.svg', 1460, 482, 170),
    sk('emp2', 'cast/karim_concerned.svg', 290, 482, 170),
])
M['w6_bridge'] = dict(transition_in={'type': 'slide-up', 'duration': 0.6}, events=[
    ev(39.05, 'growth', 'draw', duration=0.45),
    ev(wd(88, offset=0.3), 'nogrowth', 'draw', duration=0.3),
    ev(wd(90), 'values', 'write'),
    ev(wd(92), 'bridge', 'draw', duration=1.6),
    ev(wd(96, lead=0.1), 'boss2', 'draw', duration=1.0),
    ev(wd(98, offset=0.3), 'emp2', 'draw', duration=0.9),
], camera=[
    {'time': 39.0, 'duration': 0.9, 'x': 1450, 'y': 330, 'zoom': 1.4},
    {'time': wd(90, lead=0.3), 'duration': 1.0, 'x': 960, 'y': 540, 'zoom': 1.0},
])

for s in SC:
    i = s['id']
    d = {'scene_id': i, 'theme': T, 'composition': s['objective']}
    d.update(D[i])
    wj(f'src/design/{i}.design.json', d)
    m = {'scene_id': i}
    m.update(M[i])
    m['effects'] = FX
    wj(f'src/motion/{i}.motion.json', m)
    wt(f'src/scenes/{i}.tsx', "import {makeScene2D} from '@motion-canvas/2d';\nimport {studioScene} from '../studio';\n\nexport default makeScene2D(function* (view) {\n  yield* studioScene(view, '%s');\n});\n" % i)
if os.path.exists(os.path.join(P, 'src', 'scenes', 'intro.tsx')):
    os.remove(os.path.join(P, 'src', 'scenes', 'intro.tsx'))
pt = open(os.path.join(P, 'src', 'project.ts'), encoding='utf8').read()
pt = re.sub(r'// <scenes:imports>[\s\S]*?// </scenes:imports>', '// <scenes:imports>\n' + '\n'.join(f"import {s['id']} from './scenes/{s['id']}?scene';" for s in SC) + '\n// </scenes:imports>', pt)
pt = re.sub(r'scenes: \[[^\]]*\]', 'scenes: [' + ', '.join(s['id'] for s in SC) + ']', pt)
open(os.path.join(P, 'src', 'project.ts'), 'w', encoding='utf8').write(pt)
print('generated', len(SC), 'scenes')
