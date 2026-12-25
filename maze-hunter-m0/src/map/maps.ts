/**
 * 三张原创手工地图（17×13，# 墙 · 空地）。
 * 均为自绘 DFS 迷宫加开环路，校验脚本会验证连通性与多条逃生路径。
 * 不参考、不复制任何既有街机关卡布局。
 */
export interface MapTemplate {
  readonly id: string;
  readonly name: string;
  readonly rows: readonly string[];
  readonly playerSpawn: readonly [number, number];
  readonly enemySpawns: readonly (readonly [number, number])[];
}

const M1 = [
  '.#.......#.......',
  '.#.#.#.#.#.#.#.#.',
  '.#.#...#.#.#...#.',
  '.#.#####.#####.#.',
  '...#...#.#...#.#.',
  '###....#.#.#.#.##',
  '.........#.#.#...',
  '.##.##.#.#.#.#.#.',
  '.....#.#.#.#.#.#.',
  '.#.#.#.#.#.#.###.',
  '.#.#...#...#...#.',
  '.#.###########.#.',
  '.#...............',
] as const;

const M2 = [
  '.#...#.....#.....',
  '.#.#.###...#.###.',
  '...#.#...#...#...',
  '###..#.#.#.###.#.',
  '...#...#.#...#.#.',
  '.#######.###...#.',
  '.......#...#.#.#.',
  '######.###.#.#.#.',
  '.........#.#.#.#.',
  '.#######.#.###.#.',
  '.#.....#.#.#...#.',
  '.#.###.###.#.###.',
  '.....#.......#...',
] as const;

const M3 = [
  '.......#.....#...',
  '####.#.#.##..###.',
  '.......#...#...#.',
  '.###.#.#.#..##.#.',
  '.#...#.#.#.......',
  '##.###.#####.###.',
  '...#...#...#.#...',
  '.#.#.###...#...##',
  '.#.#.#.......#.#.',
  '.###.#.#######.#.',
  '.#.......#...#.#.',
  '.#.#####.#.###.#.',
  '.........#.......',
] as const;

export const MAP_TEMPLATES: readonly MapTemplate[] = [
  {
    id: 'star-lane',
    name: '星桥回廊',
    rows: M1,
    playerSpawn: [1, 6],
    enemySpawns: [[15, 6], [15, 12], [13, 10]],
  },
  {
    id: 'crystal-weave',
    name: '晶格织道',
    rows: M2,
    playerSpawn: [1, 6],
    enemySpawns: [[15, 12], [1, 12], [13, 10]],
  },
  {
    id: 'nebula-knot',
    name: '云渊岔口',
    rows: M3,
    playerSpawn: [1, 6],
    enemySpawns: [[15, 6], [1, 12], [15, 12]],
  },
];

export class Maze {
  readonly cols: number;
  readonly rows: number;
  readonly cells: boolean[][]; // true = 墙

  constructor(template: MapTemplate) {
    this.rows = template.rows.length;
    this.cols = template.rows[0].length;
    this.cells = template.rows.map((row) => Array.from(row, (ch) => ch === '#'));
    for (const row of template.rows) {
      if (row.length !== this.cols) throw new Error(`地图 ${template.id} 行宽不一致`);
    }
  }

  isWall(x: number, y: number): boolean {
    return x < 0 || y < 0 || x >= this.cols || y >= this.rows || this.cells[y][x];
  }

  /** 相邻格中心：只允许四向且目标格非墙。 */
  canStep(fromX: number, fromY: number, dirX: number, dirY: number): boolean {
    return !this.isWall(fromX + dirX, fromY + dirY);
  }
}

/**  flood fill：用于地图连通性自测。 */
export function reachableCells(maze: Maze, startX: number, startY: number): number {
  const seen = new Set<string>();
  const queue: Array<[number, number]> = [[startX, startY]];
  while (queue.length) {
    const [x, y] = queue.shift()!;
    const key = `${x},${y}`;
    if (seen.has(key) || maze.isWall(x, y)) continue;
    seen.add(key);
    queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen.size;
}

export function openCellCount(maze: Maze): number {
  let n = 0;
  for (let y = 0; y < maze.rows; y++) for (let x = 0; x < maze.cols; x++) if (!maze.isWall(x, y)) n++;
  return n;
}
