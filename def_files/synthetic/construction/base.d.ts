// Classes TypeScript cannot construct from outside (CA-16): no Dart constructor,
// and a subclass in another library still compiles.
export declare class Base {
  protected constructor(n: number);
  n: number;
}
export declare class Hidden {
  private constructor();
  static make(): Hidden;
  readonly label: string;
}
