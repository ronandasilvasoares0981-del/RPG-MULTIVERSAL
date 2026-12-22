/** Rosa dos ventos fixa no canto do mapa (não acompanha o zoom). Norte para cima. */
export default function Compass() {
  const diag = [45, 135, 225, 315]
  return (
    <div className="compass" role="img" aria-label="Bússola: norte para cima, sul para baixo, leste à direita, oeste à esquerda">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          <radialGradient id="cmp-bg" cx="50%" cy="45%" r="60%">
            <stop offset="0" stopColor="#2a1a30" stopOpacity=".95" />
            <stop offset="1" stopColor="#120b14" stopOpacity=".92" />
          </radialGradient>
        </defs>
        <circle cx="60" cy="60" r="57" fill="url(#cmp-bg)" stroke="#d9a441" strokeWidth="2" />
        <circle cx="60" cy="60" r="44" fill="none" stroke="#d9a441" strokeOpacity=".45" strokeWidth="1" />
        {Array.from({ length: 32 }, (_, i) => (
          <line key={i} x1="60" y1={i % 4 ? 7 : 5} x2="60" y2={i % 4 ? 11 : 13} stroke="#d9a441" strokeOpacity={i % 4 ? 0.5 : 0.9} strokeWidth={i % 4 ? 1 : 1.6} transform={`rotate(${i * 11.25} 60 60)`} />
        ))}
        {/* pontas diagonais (NE, SE, SO, NO) */}
        {diag.map((a) => (
          <g key={a} transform={`rotate(${a} 60 60)`}>
            <path d="M60 30 L64 56 L60 60 Z" fill="#8a6a2c" />
            <path d="M60 30 L56 56 L60 60 Z" fill="#c9a45a" />
          </g>
        ))}
        {/* pontas principais */}
        {[0, 90, 180, 270].map((a) => (
          <g key={a} transform={`rotate(${a} 60 60)`}>
            <path d="M60 17 L66 54 L60 60 Z" fill={a === 0 ? '#b8322f' : '#b0862f'} />
            <path d="M60 17 L54 54 L60 60 Z" fill={a === 0 ? '#ff6b5e' : '#f1d27a'} />
          </g>
        ))}
        <circle cx="60" cy="60" r="4.5" fill="#f1d27a" stroke="#3a2208" strokeWidth="1.5" />
        <g fontFamily="Georgia, serif" fontWeight="700" textAnchor="middle" fill="#ffe9b0" stroke="#120b14" strokeWidth="3" paintOrder="stroke">
          <text x="60" y="30" fontSize="15" fill="#ffb0a8">N</text>
          <text x="60" y="102" fontSize="14">S</text>
          <text x="98" y="65" fontSize="14">L</text>
          <text x="22" y="65" fontSize="14">O</text>
        </g>
      </svg>
    </div>
  )
}
