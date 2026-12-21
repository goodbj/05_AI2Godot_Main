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
];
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
];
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
];
export const MAP_TEMPLATES = [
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
    constructor(template) {
        this.rows = template.rows.length;
        this.cols = template.rows[0].length;
        this.cells = template.rows.map((row) => Array.from(row, (ch) => ch === '#'));
        for (const row of template.rows) {
            if (row.length !== this.cols)
                throw new Error(`地图 ${template.id} 行宽不一致`);
        }
    }
    isWall(x, y) {
        return x < 0 || y < 0 || x >= this.cols || y >= this.rows || this.cells[y][x];
    }
    /** 相邻格中心：只允许四向且目标格非墙。 */
    canStep(fromX, fromY, dirX, dirY) {
        return !this.isWall(fromX + dirX, fromY + dirY);
    }
}
/**  flood fill：用于地图连通性自测。 */
export function reachableCells(maze, startX, startY) {
    const seen = new Set();
    const queue = [[startX, startY]];
    while (queue.length) {
        const [x, y] = queue.shift();
        const key = `${x},${y}`;
        if (seen.has(key) || maze.isWall(x, y))
            continue;
        seen.add(key);
        queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    return seen.size;
}
export function openCellCount(maze) {
    let n = 0;
    for (let y = 0; y < maze.rows; y++)
        for (let x = 0; x < maze.cols; x++)
            if (!maze.isWall(x, y))
                n++;
    return n;
}
