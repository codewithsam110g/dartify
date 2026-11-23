// One library whose own names are the ones the generated JSDate and its extension
// would take, and the dart:core names its conversion relies on (HD-24).
export declare class JSDate {
  label: string;
}
export declare function JSDateToDateTime(value: number): number;
export declare class DateTime {
  x: number;
}
export declare class StateError {
  y: number;
}
export declare function convert(d: Date, list: Date[], maybe: Date | null): JSDate;
export type When = Date;
export interface Holder {
  at: Date;
  list: Date[];
  maybe?: Date;
}
