// Ícones de BUFF/DEBUFF (public/fx/buff/<id>.webp e public/fx/debuff/<id>.webp). O ícone é escolhido pelo NOME do estado.
const fold = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** [id do arquivo, nome, tipo] */
export const EFFECT_CATALOG = [
  ['reg-mana-menor', "Regeneração de mana menor", 'buff'],
  ['reg-sangue-menor', "Regeneração de sangue menor", 'buff'],
  ['reg-resistencia', "Regeneração de resistência", 'buff'],
  ['dano-perfurante-mais', "Aumento de dano perfurante", 'buff'],
  ['dano-fisico-mais', "Aumento de dano físico", 'buff'],
  ['lentidao', "Lentidão", 'debuff'],
  ['resistencia-mais', "Aumento de resistência", 'buff'],
  ['infectado', "Infectado/impregnado", 'debuff'],
  ['leveza', "Leveza", 'buff'],
  ['barreira-energia', "Barreira de energia", 'buff'],
  ['alcance', "Buff de alcance", 'buff'],
  ['perfuracao-mais', "Aumento de perfuração", 'buff'],
  ['buff-drogas', "Buff de drogas", 'buff'],
  ['sangue-mais', "Aumento de sangue", 'buff'],
  ['adrenalina', "Adrenalina", 'buff'],
  ['buff-mana', "Buff de mana", 'buff'],
  ['mana-mais', "Aumento de mana", 'buff'],
  ['dano-projetil-mais', "Aumento de dano de projétil", 'buff'],
  ['infeccao', "Infecção", 'debuff'],
  ['ricochete', "Buff de ricochete", 'buff'],
  ['vel-projetil', "Buff de velocidade de projétil", 'buff'],
  ['ganho-pontos', "Buff de ganho de pontos", 'buff'],
  ['mana-menos', "Diminuição de mana", 'debuff'],
  ['hemorragia', "Hemorragia", 'debuff'],
  ['queimadura', "Queimadura", 'debuff'],
  ['dano-projetil-menos', "Diminuição de dano de projétil", 'debuff'],
  ['critico-menos', "Diminuição de dano crítico", 'debuff'],
  ['critico-mais', "Aumento de dano crítico", 'buff'],
  ['recarga', "Redução de recarga", 'buff'],
  ['spike', "Espinhos", 'debuff'],
  ['infinidade', "Infinidade", 'buff'],
  ['insanidade-mais', "Ganho de insanidade", 'debuff'],
  ['inquebravel', "Inquebrável", 'buff'],
  ['dano-arremessavel', "Aumento de dano arremessável", 'buff'],
  ['vel-arremessavel', "Aumento de velocidade arremessável", 'buff'],
  ['sorte', "Sorte", 'buff'],
  ['insanidade-menos', "Perda de insanidade", 'buff'],
  ['controle-esper', "Aumento de controle Esper", 'buff'],
  ['dano-esper', "Aumento de dano Esper", 'buff'],
  ['buff-saude', "Buff de saúde", 'buff'],
  ['buff-por-drogas', "Buff por drogas", 'buff'],
  ['sangramento', "Sangramento", 'debuff'],
  ['sono', "Sono", 'debuff'],
  ['concentrado', "Concentrado", 'buff'],
  ['chamas', "Chamas", 'debuff'],
  ['veneno', "Veneno", 'debuff'],
  ['derretimento', "Derretimento", 'debuff'],
  ['silencio', "Silêncio", 'debuff'],
  ['atordoamento-buff', "Buff de atordoamento", 'buff'],
  ['aceleracao', "Aceleração", 'buff'],
  ['reg-mana', "Regeneração de mana", 'buff'],
  ['fraqueza', "Fraqueza", 'debuff'],
  ['vulnerabilidade', "Vulnerabilidade", 'debuff'],
  ['veneno-necrotico', "Veneno necrótico", 'debuff'],
  ['bate-papo', "Bate-papo", 'buff'],
  ['atordoado', "Atordoado", 'debuff'],
  ['calor', "Calor", 'debuff'],
  ['sobrecarregado', "Sobrecarregado", 'debuff'],
  ['paralisia', "Paralisia", 'debuff'],
  ['reg-sangue', "Regeneração de sangue", 'buff'],
  ['furtividade', "Furtividade", 'buff'],
  ['buff-forca', "Buff de força", 'buff'],
  ['buff-defesa', "Buff de defesa", 'buff'],
  ['buff-critico', "Buff crítico", 'buff'],
  ['buff-mental', "Buff mental", 'buff'],
  ['buff-resistencia', "Buff de resistência", 'buff'],
  ['buff-vel-ataque', "Buff de velocidade de ataque", 'buff'],
  ['buff-agilidade', "Buff de agilidade", 'buff'],
  ['mana-drenada', "Mana drenada", 'debuff'],
  ['corrupcao', "Corrupção", 'debuff'],
  ['sangue-quente', "Sangue quente", 'debuff'],
  ['cegueira', "Cegueira", 'debuff'],
  ['alucinacao', "Alucinação", 'debuff'],
  ['paranoia', "Paranoia", 'debuff'],
];

const BY_NAME = new Map(EFFECT_CATALOG.map(([id, name]) => [fold(name), id]));
// Outras formas de escrever o mesmo estado
const ALIASES = { 'envenenado': 'veneno', 'veneno necrosante': 'veneno-necrotico', 'necrosante': 'veneno-necrotico', 'flame': 'chamas', 'zzz': 'sono', 'spike': 'spike', 'calor extremo': 'calor', 'insanidade': 'insanidade-mais', 'maldicao': 'corrupcao',
  'vulneravel': 'vulnerabilidade', 'de buff de saude': 'buff-saude', 'de buff de mana': 'buff-mana', 'regeneracao de sangue': 'reg-sangue', 'regeneracao de mana': 'reg-mana' };
// Palavras-chave (primeira que combinar vale)
const RULES = [
  [/necro|putref|apodrec/, 'veneno-necrotico'], [/venen|toxic/, 'veneno'], [/sangr/, 'sangramento'], [/hemorrag/, 'hemorragia'],
  [/queima/, 'queimadura'], [/chama|flame|fogo/, 'chamas'], [/infec|impregn/, 'infeccao'], [/fraquez/, 'fraqueza'], [/vulnerav/, 'vulnerabilidade'],
  [/paralis/, 'paralisia'], [/silenc/, 'silencio'], [/atordo/, 'atordoado'], [/lentid/, 'lentidao'], [/calor/, 'calor'], [/sobrecarreg/, 'sobrecarregado'],
  [/derret/, 'derretimento'], [/furtiv/, 'furtividade'], [/\bsono\b|zzz|dorm/, 'sono'], [/cerqueir/, 'cegueira'], [/adrenalin/, 'adrenalina'],
  [/\bsorte\b/, 'sorte'], [/espinh|spike/, 'spike'], [/corrup|corromp|maldi/, 'corrupcao'], [/cegueir|\bcego\b/, 'cegueira'], [/alucin/, 'alucinacao'], [/paranoi/, 'paranoia'], [/sangue quente/, 'sangue-quente'], [/dren/, 'mana-drenada'], [/leveza/, 'leveza'], [/inquebr/, 'inquebravel'], [/infinid/, 'infinidade'], [/concentr/, 'concentrado'], [/acelera/, 'aceleracao'],
];
/** Id do ícone para um nome de estado, ou '' se não houver. */
export function effectIcon(name) {
  const n = fold(name);
  if (!n) return '';
  if (BY_NAME.has(n)) return BY_NAME.get(n);
  if (ALIASES[n]) return ALIASES[n];
  const r = RULES.find(([re]) => re.test(n));
  return r ? r[1] : '';
}

/** Caminho (relativo à base do site) do arquivo de um ícone: fx/buff/<id>.webp ou fx/debuff/<id>.webp */
export const fxPath = (id) => {
  const c = EFFECT_CATALOG.find((x) => x[0] === id);
  return `fx/${c ? c[2] : 'buff'}/${id}.webp`;
};

/** Valor guardado no efeito: "buff/sorte" ou "debuff/veneno" ('' se o nome não tiver ícone). */
export const iconKey = (name) => {
  const id = effectIcon(name);
  if (!id) return '';
  const c = EFFECT_CATALOG.find((x) => x[0] === id);
  return c ? `${c[2]}/${id}` : '';
};
