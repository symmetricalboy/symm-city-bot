import type {
  AnomalyKey,
  BoardCell,
  EffectiveEdges,
  HydratedHandCard,
  MatchState,
} from './types'

type EdgeName = 'top' | 'right' | 'bottom' | 'left'

const DIRECTIONS: Array<[number, number, EdgeName, EdgeName]> = [
  [-1, 0, 'top', 'bottom'],
  [0, 1, 'right', 'left'],
  [1, 0, 'bottom', 'top'],
  [0, -1, 'left', 'right'],
]

export function isCornerTile(row: number, col: number): boolean {
  return (row === 0 || row === 2) && (col === 0 || col === 2)
}

export function isCardinalEdgeTile(row: number, col: number): boolean {
  return (
    (row === 0 && col === 1) ||
    (row === 1 && col === 0) ||
    (row === 1 && col === 2) ||
    (row === 2 && col === 1)
  )
}

export function isInvertedTile(
  row: number,
  col: number,
  anomaly: AnomalyKey,
): boolean {
  if (anomaly === 'reverse_order') return true
  return (
    anomaly === 'mirror_inversion' &&
    ((row === 0 && col === 0) || (row === 2 && col === 2))
  )
}

function countSameThemeOthers(
  board: (BoardCell | null)[][] | undefined,
  theme: string | undefined,
  excludeRow: number,
  excludeCol: number,
): number {
  if (!board || !theme) return 0
  let cnt = 0
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (r === excludeRow && c === excludeCol) continue
      const cell = board[r]?.[c]
      if (cell && cell.card.theme === theme) {
        cnt += 1
      }
    }
  }
  return cnt
}

export function computeEffectiveEdgesClient(
  card: Pick<HydratedHandCard, 'top' | 'right' | 'bottom' | 'left' | 'theme'>,
  row: number,
  col: number,
  anomaly: AnomalyKey,
  board?: (BoardCell | null)[][],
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
  } else if (anomaly === 'corner_fortress' && isCornerTile(row, col)) {
    top = Math.min(10, top + 2)
    right = Math.min(10, right + 2)
    bottom = Math.min(10, bottom + 2)
    left = Math.min(10, left + 2)
    nexus_boost = true
  }

  let ascension_boost = 0
  if (anomaly === 'ascension_flux' && board) {
    ascension_boost = countSameThemeOthers(board, card.theme, row, col)
    if (ascension_boost > 0) {
      top = Math.min(10, top + ascension_boost)
      right = Math.min(10, right + ascension_boost)
      bottom = Math.min(10, bottom + ascension_boost)
      left = Math.min(10, left + ascension_boost)
    }
  }

  return { top, right, bottom, left, resonance_axes, nexus_boost, ascension_boost }
}

function shouldLockOnFlip(row: number, col: number, anomaly: AnomalyKey): boolean {
  if (anomaly === 'crystalline_lock' && row === 1 && col === 1) return true
  if (anomaly === 'cross_lock' && isCardinalEdgeTile(row, col)) return true
  return false
}

export interface TileMovePreview {
  flips: number
  triggersSymmetry: boolean
  triggersPlus: boolean
  triggersCombo: boolean
  hasResonance: boolean
  hasNexusBoost: boolean
  ascensionBoost: number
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
  const anomaly: AnomalyKey = state.active_anomaly || state.anomaly
  const boardCopy: (BoardCell | null)[][] = state.board.map((r) =>
    r.map((cell) => (cell ? { ...cell, effective: { ...cell.effective } } : null)),
  )

  boardCopy[row][col] = {
    card,
    owner: side,
    placed_by: side,
    effective: computeEffectiveEdgesClient(card, row, col, anomaly, boardCopy),
    locked: false,
  }

  // Under Theme Ascension, placing a card refreshes effective edges of all existing cards on board
  if (anomaly === 'ascension_flux') {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const cell = boardCopy[r][c]
        if (cell) {
          cell.effective = computeEffectiveEdgesClient(
            cell.card,
            r,
            c,
            anomaly,
            boardCopy,
          )
        }
      }
    }
  }

  const eff = boardCopy[row][col]!.effective
  const equalNeighbors: Array<[number, number]> = []
  const sumBuckets = new Map<number, Array<[number, number]>>()

  for (const [dr, dc, myE, nbE] of DIRECTIONS) {
    const nr = row + dr
    const nc = col + dc
    if (nr >= 0 && nr <= 2 && nc >= 0 && nc <= 2 && boardCopy[nr][nc]) {
      const nb = boardCopy[nr][nc]!
      const myVal = eff[myE]
      const nbVal = nb.effective[nbE]
      if (myVal === nbVal) {
        equalNeighbors.push([nr, nc])
      }
      if (anomaly === 'plus_harmony') {
        const sumKey = myVal + nbVal
        const arr = sumBuckets.get(sumKey) ?? []
        arr.push([nr, nc])
        sumBuckets.set(sumKey, arr)
      }
    }
  }

  const flippedKeys = new Set<string>()
  const comboQueue: Array<[number, number]> = []
  let triggersSymmetry = false
  let triggersPlus = false
  let triggersCombo = false

  const specialTargets: Array<[number, number, 'symmetry' | 'plus']> = []
  const seenSpecial = new Set<string>()

  if (equalNeighbors.length >= 2) {
    for (const [nr, nc] of equalNeighbors) {
      const k = `${nr},${nc}`
      if (!seenSpecial.has(k)) {
        seenSpecial.add(k)
        specialTargets.push([nr, nc, 'symmetry'])
      }
    }
  }

  if (anomaly === 'plus_harmony') {
    for (const coords of sumBuckets.values()) {
      if (coords.length >= 2) {
        for (const [nr, nc] of coords) {
          const k = `${nr},${nc}`
          if (!seenSpecial.has(k)) {
            seenSpecial.add(k)
            specialTargets.push([nr, nc, 'plus'])
          }
        }
      }
    }
  }

  for (const [nr, nc, kind] of specialTargets) {
    const nb = boardCopy[nr][nc]!
    if (nb.owner === oppSide && !nb.locked) {
      nb.owner = side
      if (shouldLockOnFlip(nr, nc, anomaly)) nb.locked = true
      flippedKeys.add(`${nr},${nc}`)
      comboQueue.push([nr, nc])
      if (kind === 'symmetry') triggersSymmetry = true
      else triggersPlus = true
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
    if (anomaly === 'reverse_order') return aVal < dVal
    const inv =
      anomaly === 'mirror_inversion' &&
      (((ar === 0 && ac === 0) || (ar === 2 && ac === 2)) ||
        ((dr === 0 && dc === 0) || (dr === 2 && dc === 2)))
    if (inv) return aVal < dVal
    if (anomaly === 'fallen_ace' && aVal === 1 && dVal === 10) return true
    return aVal > dVal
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
        if (doesBasicCapture(eff[myE], nb.effective[nbE], row, col, nr, nc)) {
          nb.owner = side
          if (shouldLockOnFlip(nr, nc, anomaly)) nb.locked = true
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
          if (doesBasicCapture(src.effective[myE], nb.effective[nbE], cr, cc, nr, nc)) {
            nb.owner = side
            if (shouldLockOnFlip(nr, nc, anomaly)) nb.locked = true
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
    triggersPlus,
    triggersCombo,
    hasResonance: eff.resonance_axes.length > 0,
    hasNexusBoost: eff.nexus_boost,
    ascensionBoost: eff.ascension_boost ?? 0,
  }
}

export function formatRank(val: number): string {
  return val >= 10 ? 'A' : String(val)
}
