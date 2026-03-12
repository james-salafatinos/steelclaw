import { Component } from '../ecs/Component';

export class Position extends Component {
  static readonly type = 'position';

  x: number;
  y: number;
  z: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  moveSpeed: number = 2.0;

  constructor(x: number = 0, y: number = 0, z: number = 0) {
    super();
    this.x = x;
    this.y = y;
    this.z = z;
    this.targetX = x;
    this.targetY = y;
    this.targetZ = z;
  }

  moveTo(x: number, y: number, z: number): void {
    this.targetX = x;
    this.targetY = y;
    this.targetZ = z;
  }

  wanderRandom(range: number = 10): void {
    this.targetX = (Math.random() - 0.5) * range * 2;
    this.targetZ = (Math.random() - 0.5) * range * 2;
    this.targetY = 0;
  }

  isAtTarget(threshold: number = 0.1): boolean {
    const dx = this.targetX - this.x;
    const dy = this.targetY - this.y;
    const dz = this.targetZ - this.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) < threshold;
  }

  serialize() {
    return {
      x: this.x, y: this.y, z: this.z,
      targetX: this.targetX, targetY: this.targetY, targetZ: this.targetZ,
      moveSpeed: this.moveSpeed,
    };
  }

  deserialize(data: Record<string, any>) {
    this.x = data.x || 0;
    this.y = data.y || 0;
    this.z = data.z || 0;
    this.targetX = data.targetX || 0;
    this.targetY = data.targetY || 0;
    this.targetZ = data.targetZ || 0;
    this.moveSpeed = data.moveSpeed || 2.0;
  }
}
