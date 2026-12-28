// Força de um player lida da própria ficha, para o Adaptar.
//   dano: média por turno em uma luta de 8 rodadas, contando dados, custo, Magículas, recuperação e conjurações por turno;
//   pico: o maior ataque ou turno descrito na ficha, em média, sem o limite de golpe dos chefes;
//   vida: quanto ele aguenta (Vida, Barreira, defesas prontas, reduções e curas das passivas);
//   status: Foco, Físico, Mental e substatus, para o inimigo ficar na mesma altura nos testes.

const ROUNDS = 8
// os chefes não deixam um golpe só passar disso; golpe maior que isso não acelera a luta
const ONE_HIT = 150000
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const toN = (s) => num(String(s ?? '').replace(/\./g, '').replace(',', '.'))
const MEDIA = /m[ée]dia(?:\s+de)?\s+(\d+(?:\.\d{3})*)/i
const MAG = /(\d+(?:\.\d{3})*)\s*Mag[ií]cula/i
const HUGE = 9e6

/** Média de uma conta de dados: "(5d90+10)*2,5" -> número. Devolve 0 se não for uma conta. */
export function avgExpr(text) {
  const s = String(text || '').replace(/×/g, '*').replace(/,(?=\d)/g, '.').replace(/\s+/g, '')
  if (!/\d*d\d/.test(s) || !/^[\dd.+*()-]+$/i.test(s)) return 0
  let i = 0
  const atom = () => {
    if (s[i] === '(') { i += 1; const v = sum(); if (s[i] !== ')') throw new Error('conta'); i += 1; return v }
    const m = /^(\d*)d(\d+)/i.exec(s.slice(i))
    if (m) { i += m[0].length; return (num(m[1] || 1) * (num(m[2]) + 1)) / 2 }
    const n = /^\d+(?:\.\d+)?/.exec(s.slice(i))
    if (!n) throw new Error('conta')
    i += n[0].length
    return num(n[0])
  }
  const mul = () => { let v = atom(); while (s[i] === '*') { i += 1; v *= atom() } return v }
  const sum = () => { let v = mul(); while (s[i] === '+' || s[i] === '-') { const op = s[i]; i += 1; const b = mul(); v = op === '+' ? v + b : v - b } return v }
  try { const v = sum(); return i === s.length && Number.isFinite(v) ? v : 0 } catch { return 0 }
}
/** Conta no meio de um texto: "Dano:(5d90+3)*5" -> média. */
const exprIn = (line) => avgExpr((/(?:^|[:•]\s*)([\dd(][\dd.+*×,()\s-]*)$/i.exec(line) || [])[1])

const NOT_HIT = /cura\b|cure\b|\bHP\b|reduz|bloque|defesa pronta|resist[êe]ncia|recebid|se errar|sofre metade|^\s*•?\s*queimadura|por conta própria|\bacertos? sem\b/i
const TURN = /\bturno (de|do|dos|forte|completo|normal|m[áa]ximo|\d)/i
const skills = (c) => ['magias', 'estilos', 'passivas'].flatMap((k) => (c.skills?.[k] || []).map((s) => ({ ...s, kind: k })))

/** Golpes que a ficha descreve: { v: média, cost, turn: vale o turno inteiro, once, rounds } */
function actionsOf(c, magMax) {
  const out = []
  for (const s of skills(c)) {
    if (/^testes?\b/i.test(String(s.name || ''))) continue
    // blocos de teste e de status não são dano
    const desc = String(s.description || '').split(/\n\s*\n/).filter((b) => !/^\s*(testes?|status|se s[óo] uma)\b/i.test(b)).join('\n\n')
    const dmg = String(s.damage || '')
    if (/^cura|cura pronta/i.test(dmg) || /CURA PRONTA|DEFESA PRONTA/.test(desc)) continue
    const costText = String(s.cost || '')
    const cost = /metade das mag/i.test(costText) ? magMax / 2 : toN((/\d+(?:\.\d{3})*/.exec(costText) || [])[0])
    const once = /(^|\n)•?\s*Uma vez por combate/i.test(desc) || /Dura \d+ rodadas[^\n]*uma vez por combate/i.test(desc)
    const wait = num((/recarga de (\d+) turnos?/i.exec(desc) || [])[1])
    const many = /golpe separado|\d+ (golpes|unhas|flechas|dardos)|por rodada/i.test(`${dmg}\n${desc}`)
    const whole = toN((/combate inteiro[^\n]*?cerca de (\d+(?:\.\d{3})*)/i.exec(desc) || [])[1])
    if (whole) { out.push({ name: s.name, v: whole, top: toN((MEDIA.exec(dmg) || [])[1]), cost, once: true, spread: true }); continue }
    // turnos inteiros, com o custo na mesma linha ou no título do bloco
    let head = null
    let found = false
    const push = (a) => { found = true; out.push({ name: s.name, ...a }) }
    for (const block of desc.split(/\n\s*\n/)) {
      head = null
      const rows = []
      for (const line of block.split('\n')) {
        const v = toN((MEDIA.exec(line) || [])[1])
        const isTurn = TURN.test(line)
        if (isTurn && !v) { head = { cost: toN((MAG.exec(line) || [])[1]) }; continue }
        if (!v || NOT_HIT.test(line)) continue
        if (isTurn) rows.push({ v, cost: toN((MAG.exec(line) || [])[1]) })
        else if (head) rows.push({ v, cost: head.cost, capped: /limite/i.test(line) })
      }
      const capped = rows.find((r) => r.capped)
      if (capped) push({ v: capped.v, top: Math.max(...rows.map((r) => r.v)), cost: capped.cost, turn: true })
      else rows.forEach((r) => push({ ...r, turn: true }))
    }
    // o golpe da própria magia ou estilo
    if (s.kind === 'passivas') continue
    const own = toN((MEDIA.exec(NOT_HIT.test(dmg) ? '' : dmg) || [])[1]) || avgExpr(dmg.split('•')[0])
    const written = own || (found ? 0 : desc.split('\n').filter((l) => !NOT_HIT.test(l)).map(exprIn).find((v) => v > 0) || 0)
    if (written > 0) out.push({ name: s.name, v: many ? written : Math.min(written, ONE_HIT), top: written, cost, once, wait, turn: s.kind === 'estilos' && !once })
  }
  return out
}

/** Dano das armas e dos acessórios: a melhor arma e todos os acessórios, com até 4 dados de cada. */
function itemsDamage(c) {
  let weapon = 0; let extra = 0
  for (const it of c.data?.items || []) {
    const d = String(it.desc || '')
    const list = [...d.matchAll(/(\d*)d(\d{3,})/gi)].map((m) => (num(m[1] || 1) * (num(m[2]) + 1)) / 2)
    if (!list.length) continue
    const v = list.slice(0, 1).concat(list.slice(1).sort((a, b) => b - a).slice(0, 3)).reduce((a, x) => a + x, 0)
    if (/Dados Elementais/i.test(d) && !/^Dano\b/im.test(d)) extra += v; else weapon = Math.max(weapon, v)
  }
  return weapon + extra
}

const lines = (c) => (c.skills?.passivas || []).filter((s) => !String(s.cost || '').trim()).flatMap((s) => String(s.description || '').split('\n'))
const all = (list, re) => list.flatMap((l) => [...l.matchAll(re)])

/** Magículas que voltam por turno. */
function regen(c, max) {
  const l = lines(c)
  const pct = all(l, /recupera (\d+)% das Mag[ií]culas m[áa]ximas por turno/gi).reduce((a, m) => a + (num(m[1]) / 100) * max, 0)
  const flat = all(l, /recupera ([\d.]+) Mag[ií]culas (?:por turno|no in[ií]cio de cada turno)/gi).reduce((a, m) => a + toN(m[1]), 0)
  return pct + flat
}
const castsOf = (c) => Math.max(1, ...skills(c).flatMap((s) => [...`${s.damage || ''}\n${s.description || ''}`.matchAll(/at[ée] (\d+) magias/gi)].map((m) => num(m[1]))))

/** base: dano esperado só pelo nível, para fichas que não dizem o dano. */
export function damageOf(c, base) {
  const max = num(c.bars?.stamina?.max)
  const back = regen(c, max)
  const casts = castsOf(c)
  const acts = actionsOf(c, max)
  const gear = itemsDamage(c)
  let mana = max + back * (ROUNDS - 1)
  const regular = acts.filter((a) => !a.once)
  const perTurn = (b) => {
    let best = { v: gear, why: gear ? 'armas e acessórios' : '' }
    for (const a of regular) {
      const v = a.turn ? a.v * (a.cost ? Math.min(1, b / a.cost) : 1) : a.v * Math.min(a.wait ? 1 / (a.wait + 1) : casts, a.cost ? b / a.cost : 1)
      if (v > best.v) best = { v, why: a.name }
    }
    return best
  }
  let total = 0; let turns = ROUNDS
  const why = []
  for (const a of acts.filter((x) => x.once).sort((x, y) => y.v / (y.cost || 1) - x.v / (x.cost || 1))) {
    if (a.cost > mana || !turns) continue
    const now = perTurn(mana / turns).v * turns
    const after = perTurn((mana - a.cost) / Math.max(1, a.spread ? turns : turns - 1)).v * (a.spread ? turns : turns - 1) + a.v
    if (after <= now) continue
    total += a.v; mana -= a.cost; if (!a.spread) turns -= 1
    why.push(a.name)
  }
  const t = perTurn(turns ? mana / turns : 0)
  total += t.v * turns
  if (t.why) why.unshift(t.why)
  const read = total / ROUNDS
  const dano = Math.max(1, read > 0 ? Math.max(read, base * 0.4) : base)
  const pico = Math.max(dano, ...acts.filter((a) => !a.cost || a.cost <= max).map((a) => a.top ?? a.v))
  return { dano, pico, why: read > 0 && read >= base * 0.4 ? [...new Set(why)].slice(0, 3) : ['nível do player'], casts, mag: max, back: Math.round(back) }
}

/** Quanto a ficha aguenta, já com reduções, bloqueios e curas das passivas. */
export function toughnessOf(c) {
  const life = Math.max(1, num(c.bars?.vida?.max))
  const shield = Math.max(0, num(c.bars?.barreira?.cur))
  const l = lines(c)
  const ready = Math.max(0, ...l.map((x) => toN((/DEFESA PRONTA • ([\d.]+)/.exec(x) || [])[1])))
  // barreira digitada fora de qualquer escala não entra na conta
  const odd = shield > 100 * Math.max(life, ready)
  let body = Math.max(life + (odd ? 0 : shield), ready)
  let fis = 1; let mag = 1
  for (const x of l) {
    if (/turnos|se |enquanto|aliad/i.test(x)) continue
    const f = /dano f[íi]sico recebido(?: em)?\s*(?:[−-](\d+)%|×(0,\d+))/i.exec(x) || /dano f[íi]sico recebido em ×(0,\d+)/i.exec(x)
    if (f) fis *= f[1] && !String(f[1]).includes(',') ? 1 - num(f[1]) / 100 : toN(f[2] || f[1])
    const m = /m[áa]gico(?: recebido)?\s*(?:[−-](\d+)%|×(0,\d+))/i.exec(x)
    if (m && /dano/i.test(x)) mag *= m[1] ? 1 - num(m[1]) / 100 : toN(m[2])
  }
  const cut = Math.max(0.35, (fis + mag) / 2)
  const block = l.filter((x) => /uma vez por rodada/i.test(x) && /reduz/i.test(x)).map((x) => { const m = /(\d*d\d+(?:\+\d+)?)/i.exec(x); return m ? avgExpr(m[1]) : 0 }).reduce((a, v) => a + v, 0)
  const heal = all(l, /recupera (\d*d\d+|[\d.]+) HP por turno/gi).reduce((a, m) => a + (avgExpr(m[1]) || toN(m[1])), 0)
  const half = l.some((x) => /primeiro golpe de cada rodada[^\n]*metade/i.test(x)) ? 1.3 : 1
  const anula = l.some((x) => /anula magia e habilidade hostil/i.test(x)) ? 1.25 : 1
  body = (body / cut) * half * anula + block * 3 + heal * 4
  return { vida: Math.round(body), odd: odd ? shield : 0, cut }
}

const KEYS = ['forca', 'defesa', 'pontaria', 'velocidade', 'furtividade', 'concentracao', 'inteligencia', 'sabedoria']
const usable = (v) => num(v) > 0 && num(v) < HUGE
/** Status que contam nos testes, sem os valores "infinitos". */
export const statusOf = (c) => ({
  attrs: KEYS.map((k) => c.data?.attrs?.[k]).filter(usable).map(num),
  totals: ['foco', 'fisico', 'mental'].map((k) => c.data?.totals?.[k]).filter(usable).map(num)
})
const geo = (l) => (l.length ? Math.exp(l.reduce((a, v) => a + Math.log(v), 0) / l.length) : 0)
const mean = (l) => (l.length ? l.reduce((a, v) => a + v, 0) / l.length : 0)
/** Status do grupo. Média geométrica: um player muito acima dos outros não deixa os testes impossíveis para o resto. */
export const groupStatus = (fighters) => ({
  attrs: geo(fighters.map((f) => mean(f.status?.attrs || [])).filter((v) => v > 0)),
  totals: geo(fighters.map((f) => mean(f.status?.totals || [])).filter((v) => v > 0))
})
