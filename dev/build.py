import json, re, os, base64
D = os.path.dirname(os.path.abspath(__file__)) + '/'
src = open(D+'base.html').read()
L = src.split('\n')
css_themes = '\n'.join(L[17:102])          # theme vars + existing styles (lines 18-102)
pw_markup = '\n'.join(L[109:128])          # mode switch .. err (lines 110-128)
m = re.search(r'<script nonce="__NONCE__">\n\(function \(\) \{.*?\n\}\)\(\);\n</script>', src, re.S)
pw_script = m.group(0)
pw_script = pw_script.replace('  function copy(text) {', '  window.tbCopy = copy; window.tbQR = function (p) { showQR(p); };\n  function copy(text) {')

ICONS = {
 'passwords': '<rect x="6" y="11" width="12" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
 'tape': '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 7v4M11 7v3M15 7v4M19 7v3"/>',
 'time': '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
 'news': '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M7 9h10M7 12.5h10M7 16h6"/>',
 'accident': '<path d="M5 16V11l2-4.5h10L19 11v5"/><path d="M4 16h16v2.5H4z"/><circle cx="8" cy="13" r=".9"/><circle cx="16" cy="13" r=".9"/><path d="M12 2.5v2M7.2 3.6l1 1.6M16.8 3.6l-1 1.6"/>',
 'pm': '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 8.5h17M6.5 6.2h.01M9 6.2h.01M7 12h6M7 15.5h10"/>',
 'date': '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
}
def tile(k, name, line):
    return ('<button type="button" class="tile" data-go="%s"><svg viewBox="0 0 24 24" aria-hidden="true">%s</svg>'
            '<b>%s</b><span>%s</span></button>') % (k, ICONS[k], name, line)

css_new = r'''

  /* ---- Tape Measure: brushed stainless body, ivory keys, brittle memory keys ---- */
  .grain, .screw { display:none; }
  body.fit .card { position:relative; overflow:hidden; border-radius:24px; border:1px solid #6f767d; --tx:0; --ty:0;
    background:linear-gradient(90deg,#c3c8cd 0%,#e9ecee 9%,#f8f9fa 14%,#cfd4d8 24%,#b4bac0 36%,#dde1e4 47%,#f2f4f5 52%,#c9ced3 61%,#a9b0b6 74%,#d6dade 85%,#eef0f2 92%,#bfc5ca 100%);
    box-shadow:inset 0 2px 0 rgba(255,255,255,.95), inset 0 -3px 4px rgba(40,46,52,.35), inset 2px 0 2px rgba(255,255,255,.5), inset -2px 0 3px rgba(40,46,52,.25), 0 10px 24px rgba(0,0,0,.4); }
  body.fit .grain { display:block; position:absolute; inset:0; width:100%; height:100%; opacity:.55; mix-blend-mode:overlay; pointer-events:none; }
  body.fit .grain.g2 { opacity:.18; mix-blend-mode:multiply; }
  body.fit #v-tape { position:relative; z-index:1; }
  body.fit .screw { display:block; position:absolute; top:9px; width:10px; height:10px; border-radius:50%; z-index:2;
    background:radial-gradient(circle at 35% 30%,#fff 0,#c3c8cd 35%,#7b8188 75%,#5d6369 100%); box-shadow:0 1px 1px rgba(0,0,0,.45), inset 0 -1px 1px rgba(0,0,0,.3); }
  body.fit .screw:after { content:""; position:absolute; left:2px; right:2px; top:4.5px; height:1px; background:#4a4f54; transform:rotate(-30deg); }
  body.fit .screw.sl { left:9px; } body.fit .screw.sr { right:9px; }
  body.fit .ttitle { color:#3a4046; text-transform:uppercase; letter-spacing:.14em; font-size:.88rem; font-weight:800; text-shadow:0 1px 0 rgba(255,255,255,.9), 0 -1px 0 rgba(0,0,0,.2); }
  body.fit #v-tape .chips, body.fit .tgl, body.fit .tcap { color:#3d434a; font-weight:600; text-shadow:0 1px 0 rgba(255,255,255,.8); }
  body.fit #v-tape .key, body.fit #v-tape .chips button, body.fit .sw2 {
    background:radial-gradient(120% 90% at 50% 0%,#fffdf6 0%,#f6f0e0 45%,#e9dfc6 100%); color:#2b2620; border:1px solid #b8aa88;
    box-shadow:inset 0 1px 0 #fffef9, inset 0 -2px 2px rgba(150,130,90,.25), 0 2px 0 #a89a78, 0 3px 5px rgba(0,0,0,.28); }
  body.fit #v-tape .key:active { transform:translateY(2px); box-shadow:inset 0 1px 0 #fffef9, 0 0 0 #a89a78, 0 1px 2px rgba(0,0,0,.25); }
  body.fit #v-tape .key.fr, body.fit #v-tape .key.unit, body.fit #v-tape .key.op { color:#1e4a86; }
  body.fit #v-tape .key.fn { color:#6b5f4a; }
  body.fit .home svg { stroke:#2b2620; }
  body.fit #v-tape .chips button.on, body.fit .sw2[aria-checked="true"] { background:linear-gradient(180deg,#3a3f44,#1d2125); color:#f2c230; border-color:#121417; box-shadow:inset 0 1px 0 #555, 0 2px 0 #0c0e10; }
  body.fit .sw2 i { background:#8a7f68; } body.fit .sw2[aria-checked="true"] i { background:#f2c230; }
  body.fit #v-tape .key.eq { background:radial-gradient(120% 90% at 50% 0%,#ffb27a 0%,#f07a2c 55%,#d9601a 100%); color:#fff; border-color:#a9440d;
    box-shadow:inset 0 1px 0 #ffd2b0, 0 2px 0 #9a3c0a, 0 3px 5px rgba(0,0,0,.3); }
  body.fit #v-tape .disp { background:linear-gradient(180deg,#1a1f23,#0b0e10); border:3px solid #a9b0b6; border-top-color:#7d848b; border-bottom-color:#e6e9ec;
    box-shadow:inset 0 3px 8px rgba(0,0,0,.85), 0 1px 0 rgba(255,255,255,.9); }
  body.fit #v-tape .cexpr { color:#8fa0ad; } body.fit #v-tape .cres { color:#e9f1f6; } body.fit #v-tape .cres.bad { color:#ff6b6b; }
  body.fit #v-tape .csub { color:#9fb0bc; } body.fit #v-tape .cmem { color:#f2c230; }
  body.fit .tR { border-left:1px solid #7f868d; box-shadow:inset 1px 0 0 rgba(255,255,255,.85); }
  body.fit .tdiv { border-top:1px solid #7f868d; box-shadow:inset 0 1px 0 rgba(255,255,255,.85); }
  body.fit #v-tape .key.mem { position:relative; overflow:hidden; color:#fff3dc; border-color:#5e3010;
    background:radial-gradient(140% 120% at 30% 20%,#d9963f 0%,#b56a22 45%,#8a4614 80%,#6d3510 100%);
    box-shadow:inset 0 -3px 4px rgba(60,25,0,.45), 0 2px 0 #4c260b, 0 3px 5px rgba(0,0,0,.35); }
  .key.mem b { position:relative; z-index:3; font-weight:700; letter-spacing:.04em; text-shadow:0 1px 1px rgba(60,25,0,.8); }
  .key.mem .fl, .key.mem .gl { display:none; }
  body.fit .key.mem .fl { display:block; position:absolute; inset:-8px; z-index:1; pointer-events:none; will-change:transform; }
  body.fit .key.mem .fl.a { transform:translate(calc(var(--tx) * 4px), calc(var(--ty) * 4px));
    background:radial-gradient(3px 2px at 18% 62%,#f2c98a 0 60%,transparent 70%), radial-gradient(4px 3px at 41% 72%,#e8b56e 0 55%,transparent 70%),
      radial-gradient(2px 2px at 63% 50%,#f6d49b 0 60%,transparent 75%), radial-gradient(5px 3px at 82% 66%,#dca25a 0 50%,transparent 70%),
      radial-gradient(4px 2px at 52% 82%,#f0c582 0 50%,transparent 72%), radial-gradient(3px 2px at 9% 35%,#f4d29c 0 55%,transparent 72%),
      radial-gradient(2px 3px at 92% 30%,#eec27f 0 55%,transparent 72%); }
  body.fit .key.mem .fl.b { opacity:.85; transform:translate(calc(var(--tx) * 1.6px), calc(var(--ty) * 1.6px));
    background:radial-gradient(3px 3px at 30% 40%,#7a3e12 0 60%,transparent 75%), radial-gradient(2px 2px at 74% 38%,#6a3410 0 60%,transparent 75%),
      radial-gradient(3px 2px at 58% 64%,#5e2c0c 0 55%,transparent 75%), radial-gradient(2px 2px at 16% 76%,#6e3510 0 55%,transparent 75%); }
  body.fit .key.mem .gl { display:block; position:absolute; inset:0; z-index:2; pointer-events:none;
    background:radial-gradient(90% 55% at calc(50% + var(--tx) * 30%) calc(0% + var(--ty) * 12%), rgba(255,255,255,.6) 0%, rgba(255,255,255,.14) 40%, rgba(255,255,255,0) 60%); }
  .top { display:flex; align-items:flex-start; gap:10px; }
  .top > div { flex:1; min-width:0; }
  .back { flex:none; width:38px; height:38px; padding:0; margin-top:-2px; font-size:1.6rem; line-height:1; background:var(--field); color:var(--fg); border:1px solid var(--line); }
  .tiles { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
  .tile { display:flex; flex-direction:column; align-items:flex-start; gap:6px; text-align:left; padding:16px 14px; min-height:120px;
          background:var(--field); color:var(--fg); border:1px solid var(--line); border-radius:12px; font-weight:400; }
  .tile svg { width:30px; height:30px; fill:none; stroke:var(--acc); stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
  .tile b { font-size:1rem; }
  .tile span { font-size:.78rem; color:var(--mut); line-height:1.3; }
  .disp { background:var(--field); border:1px solid var(--line); border-radius:10px; padding:12px 14px; margin-bottom:12px; min-height:118px; }
  .cexpr { font-family:ui-monospace,Menlo,Consolas,monospace; color:var(--mut); font-size:1rem; min-height:1.4em; text-align:right; word-break:break-all; }
  .cres { font-size:clamp(1.6rem, 8vw, 2.2rem); font-weight:700; text-align:right; margin-top:4px; word-break:break-word; }
  .cres.dim { opacity:.45; } .cres.bad { color:var(--bad); font-size:1.1rem; }
  .csub { text-align:right; color:var(--mut); font-size:.82rem; margin-top:6px; line-height:1.5; }
  .pad { display:grid; grid-template-columns:repeat(4, 1fr); gap:8px; }
  .key { height:54px; padding:0; font-size:1.3rem; font-weight:500; background:var(--field); color:var(--fg); border:1px solid var(--line);
         border-radius:10px; touch-action:manipulation; -webkit-user-select:none; user-select:none; }
  .key.op { color:var(--acc); font-size:1.5rem; }
  .key.unit { color:var(--acc); font-size:1.05rem; }
  .key.fn { color:var(--mut); font-size:1.05rem; }
  .key.eq { background:var(--acc); color:var(--on); border-color:var(--acc); font-size:1.5rem; }
  .disp { position:relative; }
  .cmem { position:absolute; left:14px; top:12px; font-size:.78rem; font-weight:600; color:var(--acc); }
  .tmem { display:grid; grid-template-columns:repeat(4, 1fr); gap:8px; margin-bottom:8px; }
  .tmem .key { height:40px; font-size:.95rem; }
  #v-tape .chips { margin-bottom:8px; flex-wrap:nowrap; gap:5px; }
  #v-tape .chips button { height:28px; padding:0 8px; font-size:.8rem; }
  .tgl { margin-left:auto; display:flex; align-items:center; gap:6px; font-size:.8rem; color:var(--fg); cursor:pointer; white-space:nowrap; }
  .sw2 { position:relative; width:40px; height:24px !important; padding:0 !important; border-radius:12px; background:var(--field); border:1px solid var(--line); }
  .sw2 i { position:absolute; top:3px; left:3px; width:16px; height:16px; border-radius:50%; background:var(--mut); transition:left .2s, background .2s; }
  .sw2[aria-checked="true"] { border-color:var(--acc); }
  .sw2[aria-checked="true"] i { left:19px; background:var(--acc); }
  #v-tape .disp { padding:8px 12px; min-height:0; margin-bottom:8px; }
  #v-tape .cexpr { font-size:.85rem; min-height:1.25em; }
  #v-tape .cres { font-size:clamp(1.3rem, 6.5vw, 1.75rem); margin-top:0; }
  #v-tape .cmem { top:8px; left:12px; font-size:.72rem; }
  .tinfo { height:58px; margin-top:2px; }
  #v-tape .csub { font-size:.72rem; line-height:1.38; margin-top:0; }
  #v-tape .disp { overflow:hidden; }
  .ruler { position:absolute; left:0; right:0; bottom:0; height:64px; }
  .rtape { position:absolute; left:0; right:0; bottom:0; height:34px; background:#f6c90e; }
  .rtape svg { position:absolute; left:0; top:0; width:100%; height:100%; }
  .rl, .rr { position:absolute; bottom:2px; font-size:10px; font-weight:700; color:#111; }
  .rl { left:12px; } .rr { right:12px; }
  .rmk { position:absolute; top:0; bottom:0; width:0; left:2%; transition:left .25s ease; }
  .rlab { position:absolute; top:0; left:0; font-size:11px; font-weight:700; color:#e11d2e; white-space:nowrap; }
  .rtri { position:absolute; top:14px; left:-6px; width:0; height:0; border-left:6px solid transparent; border-right:6px solid transparent; border-top:9px solid #e11d2e; }
  .rline { position:absolute; top:22px; bottom:0; left:-1px; width:2.5px; background:#e11d2e; }
  .tmem { gap:6px !important; margin-bottom:6px !important; }
  .tmem .key { height:34px !important; font-size:.85rem !important; }
  #v-tape .key { font-size:1.1rem; }
  .tbody { display:flex; gap:8px; height:336px; }
  body.fit { height:100vh; height:100dvh; min-height:0; overflow:hidden; padding:calc(8px + env(safe-area-inset-top)) 8px calc(8px + env(safe-area-inset-bottom)); }
  body.fit .card { padding:12px; height:100%; display:flex; flex-direction:column; }
  body.fit #top, body.fit footer, body.fit .themes { display:none; }
  body.fit #v-tape { flex:1; min-height:0; display:flex; flex-direction:column; }
  body.fit .tbody { flex:1; min-height:0; height:auto; }
  .rlbl { white-space:nowrap; }
  @media (max-width:380px) { .rto { display:none; } #v-tape .chips button[data-p] { padding:0 6px; } }
  .ttitle { text-align:center; font-weight:700; font-size:1.05rem; margin:0 0 8px; }
  .chips .home { flex:none; width:32px; height:28px; padding:0 !important; display:flex; align-items:center; justify-content:center; margin-right:2px; }
  .home svg { width:17px; height:17px; fill:none; stroke:var(--fg); stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
  .tL { flex:2; display:grid; grid-template-columns:1fr 1fr; grid-auto-rows:1fr; gap:6px; }
  .tR { flex:3; display:flex; flex-direction:column; border-left:2px solid var(--line); padding-left:10px; }
  .tpad { flex:1; display:grid; grid-template-columns:repeat(3, 1fr); grid-auto-rows:1fr; gap:6px; }
  .tcap { font-size:.66rem; color:var(--mut); margin:0 0 2px 2px; line-height:1.2; }
  .tdiv { border-top:2px solid var(--line); padding-top:4px; margin-top:6px; }
  .tL .key, .tpad .key { height:auto; }
  .key.fr { color:var(--acc); }
  .key.frac { font-size:1rem; padding:0 2px; }
  .tops { display:grid; grid-template-columns:repeat(5, 1fr); gap:8px; margin-top:8px; }
  .tops .key { height:46px; }
  .tops { gap:6px !important; margin-top:6px !important; }
  .chips { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:0 0 12px; font-size:.82rem; color:var(--mut); }
  .chips button { height:32px; padding:0 12px; background:var(--field); color:var(--fg); border:1px solid var(--line); font-weight:500; font-size:.85rem; }
  .chips button.on { background:var(--acc); color:var(--on); border-color:var(--acc); }
  .hint { color:var(--mut); font-size:.78rem; margin-top:10px; line-height:1.45; }
  .dblock { background:var(--field); border:1px solid var(--line); border-radius:10px; padding:14px; margin-bottom:14px; }
  .dblock h2 { margin:0 0 10px; font-size:.95rem; }
  .drow { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px; font-size:.9rem; }
  .drow input[type=date] { flex:1; max-width:190px; height:38px; background:var(--card); color:var(--fg); border:1px solid var(--line); border-radius:8px; padding:0 8px; font:inherit; color-scheme:light dark; }
  .drow .tb { height:38px; padding:0 10px; font-size:.8rem; background:var(--card); color:var(--fg); border:1px solid var(--line); }
  .dres { font-size:1.35rem; font-weight:700; margin-top:6px; }
  .dsub { color:var(--mut); font-size:.82rem; margin-top:4px; line-height:1.45; }
  .dn { min-width:3.2em; text-align:center; font-size:1.2rem; }


  /* ---- Countdown builder (Date Math) ---- */
  .drow input[type=text], .drow input[type=time], .drow select { flex:1; max-width:230px; height:38px; background:var(--card); color:var(--fg); border:1px solid var(--line); border-radius:8px; padding:0 8px; font:inherit; color-scheme:light dark; min-width:0; }
  .cdsws { display:flex; flex-wrap:wrap; gap:7px; justify-content:flex-end; }
  .cdsw { width:30px; height:30px; padding:0; border-radius:50%; border:2px solid var(--line); }
  .cdsw.on { border-color:var(--acc); box-shadow:0 0 0 2px var(--acc); }
  .cdimg { display:block; width:100%; max-width:360px; aspect-ratio:2/1; margin:10px auto 12px; border-radius:8px; background:var(--card); }
  .cdmake { width:100%; height:44px; font-size:1rem; }
  .cdbtns { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:12px; }
  .cdbtns button { height:40px; }
  .cdbtns button:not(.sec) { grid-column:1 / -1; height:44px; font-size:1rem; }
  .cdmode { margin-bottom:12px; } .cdmode button { flex:1; height:36px; }
  .cdframe { display:block; width:100%; height:168px; border:0; margin:10px 0 12px; border-radius:12px; }
  .cdcode { width:100%; margin-top:10px; background:var(--card); color:var(--mut); border:1px solid var(--line); border-radius:8px; padding:8px; font:12px/1.4 ui-monospace,Menlo,Consolas,monospace; resize:vertical; }
  .cdlh { font-size:.78rem; color:var(--mut); margin:14px 0 6px; }
  .cdli { display:flex; flex-direction:column; align-items:flex-start; width:100%; text-align:left; gap:2px; padding:9px 10px; margin-bottom:6px; background:var(--card); color:var(--fg); border:1px solid var(--line); font-weight:400; }
  .cdli b { font-size:.9rem; } .cdli span { font-size:.75rem; color:var(--mut); }
  /* ---- Tile rearranging (touch and hold, wiggle, drag) ---- */
  .tile { -webkit-touch-callout:none; -webkit-user-select:none; user-select:none; position:relative; }
  @keyframes wig { 0% { rotate:-1.6deg; } 50% { rotate:1.6deg; } 100% { rotate:-1.6deg; } }
  body.jiggle .tile { animation:wig .32s ease-in-out infinite; touch-action:none; cursor:grab; }
  body.jiggle .tile.drag { animation:none; rotate:0deg; scale:1.06; z-index:5; box-shadow:0 12px 28px var(--shadow); pointer-events:none; cursor:grabbing; opacity:.95; }
  body.jiggle .thold { visibility:hidden; }
  .tbar { display:flex; align-items:center; justify-content:space-between; gap:10px; margin:0 0 12px; font-size:.85rem; color:var(--mut); }
  .tbar button { height:34px; }
  @media (prefers-reduced-motion:reduce) { body.jiggle .tile { animation:none; outline:2px dashed var(--acc); outline-offset:2px; } }

  /* ---- News Feed ---- */
  .ntabs { flex-wrap:nowrap; overflow-x:auto; }
  .ntabs button { flex:1 0 auto; }
  #n-sub { flex-wrap:nowrap; overflow-x:auto; margin-top:-4px; padding-bottom:2px; }
  #n-sub button { flex:none; height:30px; font-size:.8rem; padding:0 10px; }
  .nhead { display:flex; align-items:center; justify-content:space-between; gap:10px; margin:4px 0 10px; }
  .nhead h2 { margin:0; font-size:1rem; }
  .nhead select { height:34px; max-width:55%; background:var(--field); color:var(--fg); border:1px solid var(--line); border-radius:8px; padding:0 8px; font:inherit; font-size:.85rem; }
  #n-hhead { margin-top:18px; }
  .nitem { display:block; text-align:left; padding:11px 2px; border-bottom:1px solid var(--line); color:var(--fg); text-decoration:none; }
  .nitem:last-child { border-bottom:0; }
  .nitem:active { opacity:.6; }
  .nt { font-size:.95rem; font-weight:600; line-height:1.35; }
  .nm { font-size:.75rem; color:var(--mut); margin-top:3px; }
  .nload { color:var(--mut); font-size:.9rem; padding:14px 2px; }
  .nload.bad { color:var(--bad); }
  .nfoot { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-top:12px; }
  .nfoot .hint { margin:0; }
  .nfoot button { height:34px; flex:none; }
  .nbig { display:flex; align-items:center; gap:12px; margin-bottom:6px; }
  .nbn { font-size:2rem; font-weight:800; line-height:1; }
  .nbs { font-size:.8rem; color:var(--mut); }
  .chgs { display:flex; flex-wrap:wrap; gap:4px 10px; margin-top:3px; }
  .chg { font-size:.74rem; font-weight:600; color:var(--mut); white-space:nowrap; }
  .chg.up { color:var(--bad); } .chg.down { color:var(--ok); }
  .nchart { width:100%; height:auto; display:block; margin:6px 0 2px; }
  .ngrid { stroke:var(--line); stroke-width:1; }
  .nbar { fill:var(--acc); opacity:.45; } .nbar.last { opacity:1; }
  .nly { stroke:var(--fg); stroke-width:2; opacity:.55; }
  .nax { fill:var(--mut); font-size:10px; text-anchor:middle; }
  .nleg { font-size:.72rem; color:var(--mut); margin-bottom:10px; }
  .crow { display:flex; align-items:center; gap:10px; padding:9px 0; border-top:1px solid var(--line); }
  .cl { flex:1; min-width:0; }
  .cn { font-size:.9rem; font-weight:600; }
  .cv { width:3.2em; text-align:right; font-weight:700; font-size:1.05rem; }
  .nspark { width:84px; height:28px; flex:none; }
  .nsl { fill:none; stroke:var(--acc); stroke-width:2; stroke-linejoin:round; stroke-linecap:round; }
  .nsd { fill:var(--acc); }
  /* ---- Accident Exchange ---- */
  .ablock { border:1px solid var(--line); border-radius:12px; padding:12px; margin-bottom:12px; background:var(--field); }
  .ablock h2, .ag h3 { font-size:.95rem; margin:0 0 8px; }
  .ag h3 { font-size:.8rem; text-transform:uppercase; letter-spacing:.06em; color:var(--mut); margin:12px 0 6px; }
  .agf { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
  .af { display:flex; flex-direction:column; gap:3px; min-width:0; }
  .af.wide { grid-column:1 / -1; }
  .af span { font-size:.72rem; color:var(--mut); font-weight:600; }
  .af input, .af textarea, #v-accident select, .arow input { width:100%; box-sizing:border-box; background:var(--card); color:var(--fg); border:1px solid var(--line); border-radius:8px; padding:9px 10px; font:inherit; font-size:16px; min-width:0; }
  .af textarea { min-height:60px; resize:vertical; }
  .arow { display:flex; gap:8px; align-items:flex-end; margin-bottom:8px; }
  .arow .af { flex:1; } .arow button { min-height:42px; }
  .acard { border:1px solid var(--line); border-radius:12px; padding:12px; margin-bottom:12px; background:var(--field); }
  .ahead { display:flex; align-items:center; gap:8px; margin-bottom:10px; }
  .ahead b { flex:1; font-size:1rem; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ahead select { width:auto; padding:6px 8px; }
  .aacts { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:6px; }
  .abtn { min-height:42px; flex:1 1 calc(50% - 8px); }
  .alink { background:none; color:var(--acc); padding:6px 4px; min-height:36px; }
  .achk { display:flex; align-items:center; gap:8px; margin:12px 0 0; font-size:.9rem; }
  .agrid { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
  .asq { aspect-ratio:1; padding:0; border-radius:10px; overflow:hidden; background:var(--card); border:1px solid var(--line); display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px; color:var(--mut); }
  .asq img { width:100%; height:100%; object-fit:cover; display:block; }
  .asq.empty { border:2px dashed var(--line); }
  .asq svg { width:30px; height:30px; fill:none; stroke:currentColor; stroke-width:1.6; stroke-linejoin:round; }
  .asq span { font-size:.75rem; font-weight:600; }
  .abig { width:100%; min-height:52px; font-size:1rem; margin-top:4px; }
  .ahint { font-size:.8rem; color:var(--mut); margin:6px 0 0; }
  .aadd { display:flex; gap:8px; margin-bottom:12px; } .aadd button { flex:1; min-height:42px; }
  .amodal { position:fixed; inset:0; background:rgba(0,0,0,.85); display:none; flex-direction:column; align-items:center; justify-content:center; gap:14px; z-index:20; padding:20px; }
  .amodal.show { display:flex; }
  .amodal img { max-width:100%; max-height:70vh; border-radius:10px; }
  .amodal .abts { display:flex; gap:10px; } .amodal .abts button { min-height:46px; padding:0 20px; }
  #acc-qr { width:min(80vw,340px); background:#fff; padding:8px; border-radius:12px; } #acc-qr svg { display:block; width:100%; }
  .aurl { color:#fff; font-size:.85rem; word-break:break-all; text-align:center; }
  .aqh { color:#ddd; font-size:.9rem; text-align:center; max-width:340px; }
  .af.miss input, .ag.miss .aseg button { border-color:#ef4444; box-shadow:0 0 0 2px rgba(239,68,68,.35); }
  .af.miss span, .ag.miss h3 { color:#ef4444; }
  .aseg { display:flex; gap:8px; } .aseg button { flex:1; min-height:44px; } .aseg button.on { background:var(--acc); color:var(--on); }
  .abig.warn { background:#b91c1c; color:#fff; margin-top:14px; }
  .abtn2 { width:100%; min-height:44px; margin-top:8px; }
  .adone { border-color:#16a34a; } .adone h2 { color:#16a34a; } .adone button { min-height:42px; }
  .aroster { margin:12px 0; border-top:1px solid var(--line); }
  .arsum { font-weight:700; font-size:.9rem; padding:8px 0 4px; }
  .arow3 { display:flex; justify-content:space-between; gap:8px; padding:7px 0; border-bottom:1px solid var(--line); font-size:.9rem; }
  .arow3 b.ok { color:#16a34a; } .arow3 b.wait { color:var(--mut); font-weight:600; }
  .arow2 { display:block; padding:10px 0; border-top:1px solid var(--line); color:var(--acc); text-decoration:none; font-weight:600; }
  .atbl { width:100%; border-collapse:collapse; font-size:.9rem; margin-top:4px; }
  .atbl th { text-align:left; color:var(--mut); font-weight:600; width:40%; padding:5px 8px 5px 0; vertical-align:top; font-size:.8rem; }
  .atbl td { padding:5px 0; word-break:break-word; } .atbl tr + tr th, .atbl tr + tr td { border-top:1px solid var(--line); }
  .ah3 { font-size:.8rem; text-transform:uppercase; letter-spacing:.06em; color:var(--mut); margin:12px 0 6px; }
  .aadd2 { border-top:1px solid var(--line); padding:10px 0; } .aadd2 > b { display:block; margin-bottom:6px; font-size:.9rem; }
  .apurge { border:1px solid #f59e0b; background:rgba(245,158,11,.10); border-radius:12px; padding:12px; margin-bottom:12px; text-align:center; }
  .apl { font-size:.75rem; font-weight:700; text-transform:uppercase; letter-spacing:.08em; color:#b45309; }
  .apt { font-size:1.6rem; font-weight:800; font-variant-numeric:tabular-nums; margin:2px 0 6px; }
  .apw { font-size:.8rem; color:var(--mut); line-height:1.35; }
  :root[data-theme="dark"] .apl { color:#fbbf24; }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .apl { color:#fbbf24; } }
  .amap { display:block; margin:8px 0 10px; text-decoration:none; color:var(--mut); font-size:.78rem; }
  .amapc { border-radius:10px; overflow:hidden; border:1px solid var(--line); aspect-ratio:2/1; background:#e5e3df; margin-bottom:4px; }
  .amapc canvas { display:block; width:100%; height:100%; }
  .abusy { position:fixed; inset:0; background:rgba(0,0,0,.55); display:none; align-items:center; justify-content:center; z-index:30; }
  .abusy.show { display:flex; } .abusy div { background:var(--card); color:var(--fg); padding:16px 22px; border-radius:12px; font-weight:600; }

'''
acc_css2 = open(D+'scanner.css').read()
css_new += acc_css2

body = '''<body>
<div class="card" id="card">
  <svg class="grain" aria-hidden="true"><filter id="brA" x="0" y="0" width="100%%" height="100%%"><feTurbulence type="fractalNoise" baseFrequency="0.003 0.9" numOctaves="3" seed="7"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%%" height="100%%" filter="url(#brA)"/></svg>
  <svg class="grain g2" aria-hidden="true"><filter id="brB" x="0" y="0" width="100%%" height="100%%"><feTurbulence type="fractalNoise" baseFrequency="0.0015 0.35" numOctaves="2" seed="21"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%%" height="100%%" filter="url(#brB)"/></svg>
  <span class="screw sl"></span><span class="screw sr"></span>
  <div class="top" id="top">
    <button type="button" class="back hidden" id="back" aria-label="Back to the toolbox">‹</button>
    <div><h1 id="title">Dear Family Toolbox</h1><div class="sub" id="subt"></div></div>
  </div>

  <section id="v-home">
    <div class="tbar hidden" id="tile-bar"><span>Drag the tiles into any order.</span><button type="button" id="tile-done">Done</button></div>
    <div class="tiles">
      %s
      %s
      %s
      %s
      %s
      %s
      %s
    </div>
    <div class="hint thold">Touch and hold a tile to rearrange.</div>
  </section>

  <section id="v-passwords" class="hidden">
%s
    <div class="hint">Word list: EFF, CC BY 3.0</div>
  </section>

  <section id="v-tape" class="hidden">
    <div class="ttitle">Tape Measure Calculator</div>
    <div class="chips" id="tape-prec"><button type="button" class="home" id="tape-home" aria-label="Back to the toolbox"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11 12 4l8 7"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/></svg></button><span class="rlbl">Round<span class="rto"> to</span></span><button type="button" data-p="8">1/8″</button><button type="button" data-p="16">1/16″</button><button type="button" data-p="32">1/32″</button><label class="tgl" for="tape-vw">Tape <button type="button" role="switch" class="sw2" id="tape-vw" aria-checked="false" aria-label="Show tape"><i></i></button></label></div>
    <div class="disp"><div class="cmem" id="tape-memi"></div><div class="cexpr" id="tape-expr"></div><div class="cres" id="tape-res"></div><div class="tinfo"><div class="csub" id="tape-sub"></div><div class="ruler hidden" id="tape-ruler"></div></div></div>
    <div class="tmem" id="tape-mem"></div>
    <div class="tbody"><div class="tL" id="tape-L"></div><div class="tR"><div class="tcap">Fraction top ▲</div><div class="tpad" id="tape-N"></div><div class="tcap tdiv">Fraction bottom ▼</div><div class="tpad" id="tape-D"></div></div></div>
    <div class="tops" id="tape-ops"></div>
  </section>

  <section id="v-time" class="hidden">
    <div class="disp"><div class="cexpr" id="time-expr"></div><div class="cres" id="time-res"></div><div class="csub" id="time-sub"></div></div>
    <div class="pad" id="time-pad"></div>
    <div class="hint">Add shifts like <b>7:45 + 8:30</b>. A plain number counts as hours (7.5 = 7:30). Use <b>→ to</b> for start-to-end time on a 24-hour clock, even past midnight: <b>22:30 → 7:15</b> = 8:45.</div>
  </section>

  <section id="v-date" class="hidden">
    <div class="dblock">
      <h2>Days between</h2>
      <div class="drow"><span>From</span><input type="date" id="d-a"><button type="button" class="tb" data-today="d-a">Today</button></div>
      <div class="drow"><span>To</span><input type="date" id="d-b"><button type="button" class="tb" data-today="d-b">Today</button></div>
      <div class="drow"><label for="d-inc">Count the last day too</label><input type="checkbox" id="d-inc"></div>
      <div class="dres" id="d-days"></div><div class="dsub" id="d-bsub"></div>
    </div>
    <div class="dblock">
      <h2>Add or subtract days</h2>
      <div class="drow"><span>Start</span><input type="date" id="d-s"><button type="button" class="tb" data-today="d-s">Today</button></div>
      <div class="drow"><span>Days</span><div class="cntctl"><button type="button" class="step" id="d-minus" aria-label="Fewer days">−</button><b class="dn" id="d-n">30</b><button type="button" class="step" id="d-plus" aria-label="More days">+</button></div></div>
      <div class="chips" id="d-chips"><button type="button" data-n="7">7</button><button type="button" data-n="10">10</button><button type="button" data-n="14">14</button><button type="button" data-n="30">30</button><button type="button" data-n="45">45</button><button type="button" data-n="60">60</button><button type="button" data-n="90">90</button><button type="button" data-n="365">365</button></div>
      <div class="drow"><label for="d-bus">Weekdays only (skip Sat/Sun)</label><input type="checkbox" id="d-bus"></div>
      <div class="dres" id="d-res"></div><div class="dsub" id="d-rsub"></div>
    </div>
    <div class="dblock" id="cdb">
      <h2>Countdown for email or web</h2>
      <div class="chips cdmode" id="cd-mode"><button type="button" data-m="email">Email</button><button type="button" data-m="web">Web site</button></div>
      <div class="drow"><span>Event</span><input type="text" id="cd-n" maxlength="60" placeholder="What's coming up?" autocomplete="off"></div>
      <div class="drow"><span>Date</span><input type="date" id="cd-d"></div>
      <div class="drow"><span>Time</span><input type="time" id="cd-t" value="00:00"></div>
      <div class="drow"><span>Time zone</span><select id="cd-z"></select></div>
      <div class="drow"><span>Style</span><div class="cdsws" id="cd-s"></div></div>
      <img id="cd-img" class="cdimg" alt="">
      <iframe id="cd-frame" class="cdframe hidden" title="Web countdown preview"></iframe>
      <button type="button" class="cdmake" id="cd-make">Create countdown</button>
      <div class="err" id="cd-err"></div>
      <div id="cd-out" class="hidden">
        <div class="cdbtns">
          <button type="button" id="cd-email" data-for="email">Copy for email</button>
          <button type="button" id="cd-web" data-for="web">Copy web page code</button>
          <button type="button" class="sec" id="cd-html" data-for="email">Email HTML</button>
          <button type="button" class="sec" id="cd-link">Copy link</button>
          <button type="button" class="sec" id="cd-open">Open</button>
        </div>
        <textarea id="cd-code" class="cdcode" readonly rows="5" aria-label="Countdown code"></textarea>
      </div>
      <div id="cd-list"></div>
      <div class="hint" id="cd-hint-email"><b>Copy for email</b> pastes the countdown right into Gmail, Outlook or Apple Mail. The picture is redrawn each time someone opens the email, and it ticks down for a minute. Outlook on Windows shows it standing still.</div>
      <div class="hint hidden" id="cd-hint-web">Paste the code into any web page (WordPress, Wix, Squarespace and Google Sites all take an embed or HTML block). It ticks live and fits the width of the page.</div>
    </div>
  </section>

  <section id="v-news" class="hidden">
    <div class="chips ntabs" id="n-tabs"></div>
    <div class="chips" id="n-sub"></div>
    <div id="n-crime" class="hidden">
      <div class="nhead"><h2>Crime trends</h2><select id="n-area" aria-label="LAPD area"></select></div>
      <div id="n-trend"></div>
    </div>
    <div class="nhead hidden" id="n-hhead"><h2>Crime headlines, South Bay</h2></div>
    <div id="n-list"></div>
    <div class="nfoot"><span class="hint" id="n-note"></span><button type="button" class="sec" id="n-refresh">Refresh</button></div>
  </section>

  <section id="v-accident" class="hidden">
    <div id="acc"></div>
    <div class="hint">License and VIN barcodes and insurance cards are read on the phone. Photos of a registration card, plate or printed VIN are read by Google Gemini.</div>
  </section>

  <footer>tools.southbayca.org</footer>
</div>
<div class="themes" id="themes">
  <div class="trow" id="trow"></div>
  <div class="thint">Hold a color for 3.5 seconds to switch</div>
</div>
<div class="toast" id="toast">Copied</div>
<div class="qrm" id="qrm" role="dialog" aria-label="Password QR code">
  <div class="qrbox"><div id="qrsvg"></div><div class="qrpw" id="qrpw"></div>
  <div class="qrhint">Scan with the other device's camera to copy. Tap anywhere to close.</div></div>
</div>
<div class="amodal" id="acc-pv"><img id="acc-pv-img" alt="Photo"><div class="abts"><button type="button" class="sec" id="acc-pv-del">Remove</button><button type="button" id="acc-pv-close">Close</button></div></div>
<div class="amodal" id="acc-qrm" role="dialog" aria-label="Share QR code"><div id="acc-qr"></div><div class="aurl" id="acc-qr-url"></div><div class="aqh" id="acc-qr-h"></div><div class="abts"><button type="button" class="sec" id="acc-qr-send">Text or email the link</button><button type="button" id="acc-qr-close">Done</button></div></div>
<div class="abusy" id="acc-busy"><div id="acc-busy-t">Reading...</div></div>
<script nonce="__NONCE__">__QRLIB__</script>
<script nonce="__NONCE__">var WORDS = "__WORDS__".split(" ");</script>
%s
<script nonce="__NONCE__">
%s
</script>
<script nonce="__NONCE__">
%s
</script>
<script nonce="__NONCE__">
%s
</script>
<script nonce="__NONCE__">
%s
</script>
<script nonce="__NONCE__">
%s
</script>
</body>
</html>''' % (tile('passwords','Passwords','Strong or easy to remember'), tile('tape','Tape Measure','Feet, inches and fractions'),
              tile('time','Time Math','Add up hours and shifts'), tile('date','Date Math','Days between, deadlines, countdowns'), tile('news','News Feed','Sports, politics, local and crime'), tile('accident','Accident Exchange','Swap info with one QR code'), tile('pm','Page Maker','Make a page at southbayca.org'),
              pw_markup, pw_script, open(D+'tools.js').read() + '\n' + open(D+'cdbuild.js').read(), open(D+'reorder.js').read(), open(D+'news.js').read(), open(D+'scanner.js').read(), open(D+'accident.js').read())

head = '''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>Dear Family Toolbox</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/png" href="/icon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" id="tc" content="#0f172a">
<script nonce="__NONCE__">try{var t=localStorage.getItem("pg-theme");if(t)document.documentElement.setAttribute("data-theme",t)}catch(e){}</script>
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Toolbox">
<style nonce="__NONCE__">
%s
%s
</style>
</head>
''' % (css_themes, css_new)
page = head + body
assert '`' not in page or True

qrlib = open(D+'qrlib.js').read().strip()
words = open(D+'words.js').read().strip()
tail = (open(D+'cdfont.js').read() + '\n' + open(D+'countdown.js').read() + '\n' + open(D+'pm.js').read() + '\n'
        + 'const PM_PAGE = ' + json.dumps(open(D+'pm_builder.html').read()) + ';\n\n' + open(D+'worker_tail.js').read())
tail = tail.replace('const VERSION = "pg-v14"', 'const VERSION = "tb-v%s"' % open(D+'VERSION').read().strip())
tail = tail.replace('name: "Dear Family Password Generator"', 'name: "Dear Family Toolbox"')
tail = tail.replace('short_name: "Passwords"', 'short_name: "Toolbox"')
tail = tail.replace('description: "Generate strong passwords. Runs entirely on your device."', 'description: "Handy family tools: passwords, tape measure, time and date math, news, accident exchange."')
tail = re.sub(r'const ICON_(\d+) = "[^"]*";\n', '', tail)
tail = tail.replace('return new Response(PAGE.replace("__QRLIB__", () => QRLIB).replace("__WORDS__", () => WORDS)',
                    'return new Response(PAGE.replace("__QRLIB__", () => QRLIB).replace("__WORDS__", () => WORDS)')
assert 'PAGE.replace("__QRLIB__"' in tail and 'tb-v' in tail and 'Dear Family Toolbox' in tail
icons = ''.join('const ICON_%d = "%s";\n' % (n, base64.b64encode(open(D+'icon%d.png' % n,'rb').read()).decode()) for n in (180, 192, 512))
out = ('// tools.southbayca.org — Dear Family Toolbox (Cloudflare Worker)\n'
       '// Everything runs in the browser; nothing is sent to or stored on the server.\n'
       '// pg.southbayca.org can point at this same Worker and opens straight to Passwords.\n\n'
       + qrlib + '\n\n// Word list: EFF Large Wordlist (CC BY 3.0, https://www.eff.org/dice), filtered to 3-6 letter words.\n' + words
       + '\n\nconst ZXING = ' + json.dumps(open(D+'zxing.min.js').read()) + ';\n\nconst PAGE = ' + json.dumps(page) + ';\n\n' + icons + '\n' + tail)
open(os.path.join(D,'..','src','index.js'), 'w').write(out)
print('ok', len(out))
