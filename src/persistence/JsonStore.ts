import * as fs from 'fs';
import * as path from 'path';

export class JsonStore {
  private dataDir: string;

  constructor(dataDir: string = path.join(process.cwd(), 'data')) {
    this.dataDir = dataDir;
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  save(filename: string, data: any): void {
    const filePath = path.join(this.dataDir, `${filename}.json`);
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  load(filename: string): any | null {
    const filePath = path.join(this.dataDir, `${filename}.json`);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  }

  exists(filename: string): boolean {
    return fs.existsSync(path.join(this.dataDir, `${filename}.json`));
  }

  list(): string[] {
    if (!fs.existsSync(this.dataDir)) return [];
    return fs.readdirSync(this.dataDir)
      .filter(f => f.endsWith('.json'))
      .map(f => f.replace('.json', ''));
  }
}
