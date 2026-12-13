// A generic class another library imports under a prefix (see main.d.ts).
export interface NodeConfig {
  x?: number;
}

export declare class Node<Config extends NodeConfig = NodeConfig> {
  constructor(config?: Config);
  x(): number;
}
