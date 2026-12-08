// 确定性种子随机数生成器（Mulberry32），确保重放与截图完全可复现

export class SeededRng {
  constructor(seed = 20261208) {
    this.state = (seed >>> 0) || 1;
  }

  next() {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min, max) {
    return min + (max - min) * this.next();
  }

  int(min, maxInclusive) {
    return Math.floor(this.range(min, maxInclusive + 1));
  }

  pick(list) {
    if (!list.length) return undefined;
    return list[Math.floor(this.next() * list.length)];
  }
}
