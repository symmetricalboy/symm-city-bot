import type {
  AnomalyKey,
  BoardCell,
  EffectiveEdges,
  HydratedHandCard,
  MatchState,
} from './types'

const DIRECTIONS: Array<[number, number, keyof EffectiveEdges, keyof EffectiveEdges]> = [
  [-1, 0, 'top', 'bottom'],
  [0, 1, 'right', 'left'],
  [1, 0, 'bottom', 'top'],
  [0, -1, 'left', 'right'],
]

export function isInvertedTile(row: number, col: number, anomaly: AnomalyKey): boolean {
  return (
    anomaly === 'mirror_inversion' &&
    ((row === 0 && col === 0) || (row === 2 && col === 2))
  )
}

export function computeEffectiveEdgesClient(
  card: Pick<HydratedHandCard, 'top' | 'right' | 'bottom' | 'left'>,
  row: number,
  col: number,
  anomaly: AnomalyKey,
): EffectiveEdges {
  let top = card.top
  let right = card.right
  let bottom = card.bottom
  let left = card.left
  const resonance_axes: string[] = []

  if (card.left === card.right && col === 1) {
    left = Math.min(10, left + 1)
    right = Math.min(10, right + 1)
    resonance_axes.push('H')
  }
  if (card.top === card.bottom && row === 1) {
    top = Math.min(10, top + 1)
    bottom = Math.min(10, bottom + 1)
    resonance_axes.push('V')
  }

  let nexus_boost = false
  if (anomaly === 'nexus_overcharge' && row === 1 && col === 1) {
    top = Math.min(10, top + 1)
    right = Math.min(10, right + 1)
    bottom = Math.min(10, bottom + 1)
    left = Math.min(10, left + 1)
    nexus_boost = true
  }

  return { top, right, bottom, left, resonance_axes, nexus_boost }
}

export interface TileMovePreview {
  flips: number
  triggersSymmetry: boolean
  triggersCombo: boolean
  hasResonance: boolean
  hasNexusBoost: boolean
}

export function previewCardPlacement(
  state: MatchState,
  side: 'A' | 'B',
  card: HydratedHandCard,
  row: number,
  col: number,
): TileMovePreview | null {
  if (state.board[row]?.[col] !== null) return null

  const oppSide = side === 'A' ? 'B' : 'A'
  const anomaly = state.anomaly
  const boardCopy: (BoardCell | null)[][] = state.board.map((r) =>
    r.map((cell) => (cell ? { ...cell, effective: { ...cell.effective } } : null)),
  )

  const eff = computeEffectiveEdgesClient(card, row, col, anomaly)
  boardCopy[row][col] = {
    card,
    owner: side,
    placed_by: side,
    effective: eff,
    locked: false,
  }

  const equalNeighbors: Array<[number, number]> = []
  for (const [dr, dc, myE, nbE] of DIRECTIONS) {
    const nr = row + dr
    const nc = col + dc
    if (nr >= 0 && nr <= 2 && nc >= 0 && nc <= 2 && boardCopy[nr][nc]) {
      const nb = boardCopy[nr][nc]!
      if ((eff[myE] as number) === (nb.effective[nbE] as number)) {
        equalNeighbors.push([nr, nc])
      }
    }
  }

  const flippedKeys = new Set<string>()
  const comboQueue: Array<[number, number]> = []
  let triggersSymmetry = false
  let triggersCombo = false

  if (equalNeighbors.length >= 2) {
    const oppEqual = equalNeighbors.filter(([nr, nc]) => {
      const nb = boardCopy[nr][nc]!
      return nb.owner === oppSide && !nb.locked
    })
    if (oppEqual.length > 0) {
      triggersSymmetry = true
      for (const [nr, nc] of oppEqual) {
        boardCopy[nr][nc]!.owner = side
        if (anomaly === 'crystalline_lock' && nr === 1 && nc === 1) {
          boardCopy[nr][nc]!.locked = true
        }
        flippedKeys.add(`${nr},${nc}`)
        comboQueue.push([nr, nc])
      }
    }
  }

  const doesBasicCapture = (
    aVal: number,
    dVal: number,
    ar: number,
    ac: number,
    dr: number,
    dc: number,
  ): boolean => {
    const inv = isInvertedTile(ar, ac, anomaly) || isInvertedTile(dr, dc, anomaly)
    return inv ? aVal < dVal : aVal > dVal
  }

  for (const [dr, dc, myE, nbE] of DIRECTIONS) {
    const nr = row + dr
    const nc = col + dc
    const key = `${nr},${nc}`
    if (
      nr >= 0 &&
      nr <= 2 &&
      nc >= 0 &&
      nc <= 2 &&
      boardCopy[nr][nc] &&
      !flippedKeys.has(key)
    ) {
      const nb = boardCopy[nr][nc]!
      if (nb.owner === oppSide && !nb.locked) {
        if (
          doesBasicCapture(
            eff[myE] as number,
            nb.effective[nbE] as number,
            row,
            col,
            nr,
            nc,
          )
        ) {
          nb.owner = side
          if (anomaly === 'crystalline_lock' && nr === 1 && nc === 1) {
            nb.locked = true
          }
          flippedKeys.add(key)
        }
      }
    }
  }

  while (comboQueue.length > 0) {
    const [cr, cc] = comboQueue.shift()!
    const src = boardCopy[cr][cc]!
    for (const [dr, dc, myE, nbE] of DIRECTIONS) {
      const nr = cr + dr
      const nc = cc + dc
      const key = `${nr},${nc}`
      if (nr >= 0 && nr <= 2 && nc >= 0 && nc <= 2 && boardCopy[nr][nc]) {
        const nb = boardCopy[nr][nc]!
        if (nb.owner === oppSide && !nb.locked) {
          if (
            doesBasicCapture(
              src.effective[myE] as number,
              nb.effective[nbE] as number,
              cr,
              cc,
              nr,
              nc,
            )
          ) {
            nb.owner = side
            if (anomaly === 'crystalline_lock' && nr === 1 && nc === 1) {
              nb.locked = true
            }
            flippedKeys.add(key)
            comboQueue.push([nr, nc])
            triggersCombo = true
          }
        }
      }
    }
  }

  return {
    flips: flippedKeys.size,
    triggersSymmetry,
    triggersCombo,
    hasResonance: eff.resonance_axes.length > 0,
    hasNexusBoost: eff.nexus_boost,
  }
}

export function formatRank(val: number): string {
  return val >= 10 ? 'A' : String(val)
}
