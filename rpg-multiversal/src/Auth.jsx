import { useState } from 'react'
import { supabase } from './supabase'

// mensagens do Supabase em português
const authMsg = (m = '') => {
  if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.'
  if (/email not confirmed/i.test(m)) return 'Confirme seu e-mail antes de entrar (veja a caixa de entrada e o spam).'
  if (/already registered|already exists/i.test(m)) return 'Este e-mail já tem conta. Use “Já tenho conta”.'
  if (/password should be at least/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.'
  if (/email rate limit/i.test(m)) return 'O site atingiu o limite de e-mails de confirmação por hora. Tente de novo mais tarde (ou avise o mestre).'
  const wait = m.match(/after (\d+) seconds?/i)
  if (wait) return `Por segurança, espere ${wait[1]} segundos antes de tentar de novo.`
  if (/rate limit|too many/i.test(m)) return 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.'
  if (/failed to fetch|network/i.test(m)) return 'Sem conexão com o servidor. Verifique a internet.'
  return m
}

export default function Auth() {
  const [mode, setMode] = useState('in')
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setMsg('')
    const fn = mode === 'in' ? supabase.auth.signInWithPassword : supabase.auth.signUp
    let data, error
    try {
      ;({ data, error } = await fn.call(supabase.auth, { email: email.trim().toLowerCase(), password: pass }))
    } catch (e) {
      error = { message: navigator.onLine ? 'Não foi possível falar com o servidor. Tente de novo.' : 'Você está sem internet.' }
    }
    setBusy(false)
    if (error) return setMsg(authMsg(error.message))
    if (mode === 'up' && !data.session) setMsg('Conta criada! Confirme o e-mail para entrar.')
  }

  return (
    <div className="auth-wrap">
      <form className="panel auth" onSubmit={submit}>
        <h1 className="brand big">⚔ RPG Multiversal</h1>
        <p className="muted center">{mode === 'in' ? 'Entre para abrir suas fichas' : 'Crie sua conta de aventureiro'}</p>
        <label className="field"><span>E-mail</span>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </label>
        <label className="field"><span>Senha</span>
          <input type="password" required minLength={6} value={pass} onChange={(e) => setPass(e.target.value)}
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />
        </label>
        {msg && <p className="notice">{msg}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Aguarde…' : mode === 'in' ? 'Entrar' : 'Criar conta'}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg('') }}>
          {mode === 'in' ? 'Ainda não tenho conta' : 'Já tenho conta'}
        </button>
      </form>
    </div>
  )
}
