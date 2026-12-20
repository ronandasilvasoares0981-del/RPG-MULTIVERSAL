import { useState } from 'react'
import { supabase } from './supabase'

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
    const { data, error } = await fn.call(supabase.auth, { email, password: pass })
    setBusy(false)
    if (error) return setMsg(error.message)
    if (mode === 'up' && !data.session) setMsg('Conta criada! Confirme o e-mail para entrar.')
  }

  return (
    <div className="auth-wrap">
      <form className="panel auth" onSubmit={submit}>
        <h1 className="brand big">⚔ RPG Multiversal</h1>
        <p className="muted center">{mode === 'in' ? 'Entre para abrir suas fichas' : 'Crie sua conta de aventureiro'}</p>
        <label className="field"><span>E-mail</span>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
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
