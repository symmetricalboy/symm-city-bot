import { useState } from 'react'
import { API_BASE_URL } from '../api'

interface CitizenAvatarProps {
  userId: number
  name: string
  size?: number
  className?: string
  round?: boolean
}

export function CitizenAvatar({
  userId,
  name,
  size = 36,
  className = '',
  round = true,
}: CitizenAvatarProps) {
  const [failed, setFailed] = useState(false)
  const initial = ((name || 'C').replace(/^@/, '').trim()[0] || 'C').toUpperCase()
  const src = `${API_BASE_URL}/api/social/avatar/${userId}`

  return (
    <span
      className={`citizen-avatar-wrap ${round ? 'is-round' : ''} ${className}`}
      style={{
        inlineSize: `${size}px`,
        blockSize: `${size}px`,
        fontSize: `${Math.max(11, Math.round(size * 0.44))}px`,
      }}
      aria-hidden="true"
    >
      {!failed && userId > 0 ? (
        <img
          src={src}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          className="citizen-avatar-img"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="citizen-avatar-initial">{initial}</span>
      )}
    </span>
  )
}
