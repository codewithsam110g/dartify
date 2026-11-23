// Two script files augment Date: one extension, owned by the first file (HD-06),
// next to the value companion whose constructor and statics are reported (HD-24).
interface Date {
  shifted(days: number): Date;
  readonly epochDays: number;
  tag?: string;
  history: Date[];
}
declare var Date: {
  new (label: string): Date;
  stamp(): number;
  readonly epoch: number;
  prototype: Date;
};
