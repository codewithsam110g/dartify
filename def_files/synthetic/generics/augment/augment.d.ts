// A script file: these merge into the lib types. `this` is the extended type with
// its arguments, and an inline object type keeps the lib type's parameters.
interface Array<T> {
  /** The array itself, as `this`. */
  self(): this;
  /** A literal over the lib type's parameter. */
  box(x: { v: T }): this;
  wrap(): { inner: T };
}
interface Date {
  me(): this;
}
