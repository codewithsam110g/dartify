// b declares its own JSDate: it reaches the shared one through a prefix and
// hides the name from its re-export.
export declare class JSDate {
  label: string;
}
export declare function b(d: Date): JSDate;
