import { rankClass } from './lib'

// Regras do mestre (28/12/2026): pontos para criar uma habilidade em cada rank
const COSTS = [
  [['E', 'D'], '1'],
  [['C', 'B'], '2'],
  [['A'], '3'],
  [['S'], '5 a 7'],
  [['Definitivo'], '15 a 20'],
  [['Único'], '40 a 50'],
  [['Lendário', 'Divino'], 'o mestre diz']
]
const SPEND = [
  ['Magia', 'Upgrade'],
  ['Passiva comum ou de raça', 'Upgrade'],
  ['Passiva de classe', 'ponto daquela classe'],
  ['Magia de classe', 'Upgrade ou ponto daquela classe']
]

const RULES = [
  'Se faltar ponto, a habilidade não entra na ficha.',
  'Para melhorar, paga só a diferença entre os ranks. Exemplo: de B para A, 1 ponto.',
  'Ponto de uma classe não serve para outra classe.',
  'Quando o custo varia, gastar mais deixa a habilidade mais forte.',
  'Quem desconta os pontos e muda o rank é o mestre.'
]
const EARN = [
  ['Upgrade', '1 por level do personagem.'],
  ['Classe', '1 por level daquela classe.'],
  ['Status', 'pela tabela de level. Só sobe status, não cria habilidade.'],
  ['Elementos', 'não dão pontos.']
]

/** Tabela de custo das habilidades (Anotações, embaixo da História, e nas abas de Magias e Passivas). */
export default function CustoRanks({ open = false }) {
  return (
    <details className="coin-table rank-costs" open={open}>
      <summary>Pontos: custo de cada rank e regras</summary>
      <div className="rank-costs-grid">
        <table>
          <thead><tr><th>Rank</th><th>Pontos</th></tr></thead>
          <tbody>
            {COSTS.map(([ranks, pts]) => (
              <tr key={ranks[0]}><td>{ranks.map((r) => <span key={r} className={rankClass(r)}>{r}</span>)}</td><td>{pts}</td></tr>
            ))}
          </tbody>
        </table>
        <div>
          <table>
            <thead><tr><th>Para criar</th><th>Gasta</th></tr></thead>
            <tbody>{SPEND.map(([what, pt]) => <tr key={what}><td>{what}</td><td>{pt}</td></tr>)}</tbody>
          </table>
        </div>
        <div>
          <h5>Regras</h5>
          <ul>{RULES.map((r) => <li key={r}>{r}</li>)}</ul>
          <h5>Como ganhar pontos</h5>
          <ul>{EARN.map(([k, v]) => <li key={k}><b>{k}:</b> {v}</li>)}</ul>
        </div>
      </div>
    </details>
  )
}
