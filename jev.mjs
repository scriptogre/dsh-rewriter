const checks = {
  clarity: 'Is the candidate harder to understand on the first read than the baseline?',
  meaning: 'Does the candidate lose or change an important fact from the original that the baseline preserved?',
  filler: 'Does the candidate contain more unnecessary wording than the baseline?',
  question: 'Does the candidate introduce a question absent from both the original and the baseline?',
  certainty: 'Does the candidate make a claim more certain than the original and baseline support?',
}
const questions = Object.fromEntries(Object.entries(checks).map(([name, instructions]) =>
  [name, { type: 'noul', instructions }]))

export default async function checkRewrite(candidate, { vars, test }) {
  const baseline = test.metadata?.baseline
  if (!baseline) throw new Error('Set metadata.baseline for this case')
  if (candidate === baseline) return { pass: true, score: 1, reason: 'Identical to baseline' }
  const key = process.env.TYPESAFE_API_KEY
  if (!key) throw new Error('Missing TYPESAFE_API_KEY')
  const state = { original: vars.original, baseline, candidate }
  const response = await fetch('https://api.typesafe.ai/v1/systemone', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'jev-latest', state, questions }),
  })
  if (!response.ok) throw new Error(`Jev HTTP ${response.status}`)
  const { answers } = await response.json()
  const flags = []
  for (const name of Object.keys(checks)) {
    const p = answers?.[name]?.noul
    if (!Number.isFinite(p) || p < 0 || p > 1) throw new Error(`Invalid Jev answer: ${name}`)
    if (p >= 0.5) flags.push(`${p >= 0.8 ? 'FAIL' : 'REVIEW'} ${name} ${p.toFixed(2)}`)
  }
  const failed = flags.some(flag => flag.startsWith('FAIL'))
  return { pass: !failed, score: Number(!failed), reason: flags.join(', ') || 'No regression' }
}
