/** Cube colours never depend on theme or accent. */
export const CUBE = { yellow: '#F5CF2E', white: '#FAFAF7', green: '#1F9D57', blue: '#2459C9', orange: '#F07C1D', red: '#CC2936' }
export const BODY = '#232326'
export const GRAY = '#7C7A7E'
/** Stickers that do not matter at the moment sink into the cube body. */
export const FAINT = '#303034'

export type Scheme = Record<string, string>
/** Yellow on top, green in front: how the cube is held for F2L, OLL and PLL. */
export const YELLOW_TOP: Scheme = { U: CUBE.yellow, D: CUBE.white, F: CUBE.green, B: CUBE.blue, R: CUBE.orange, L: CUBE.red }
/** White on top, green in front: competition scramble orientation. */
export const WHITE_TOP: Scheme = { U: CUBE.white, D: CUBE.yellow, F: CUBE.green, B: CUBE.blue, R: CUBE.red, L: CUBE.orange }
