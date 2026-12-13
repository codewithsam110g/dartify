// JavaScript implementation of main.d.ts for the js_interop runtime gate.
globalThis.self = globalThis;
class KonvaNode {
  constructor(config) {
    this._x = config && config.x !== undefined ? config.x : 0;
  }
  x() {
    return this._x;
  }
}
// main.d.ts's own Node holds a node.d.ts Node; both bind the global `Node`, so
// the global is main's and the probe builds node.d.ts's objects itself.
globalThis.makeKonvaNode = (x) => new KonvaNode({ x });
globalThis.Node = class {
  constructor(node) {
    this.node = node;
  }
};
globalThis.Thing = class {
  constructor() {
    this.label = "thing";
    this.other = this;
  }
};
globalThis.Style = class {
  constructor(options) {
    this.scale = options && options.scale !== undefined ? options.scale : 1;
    this.color = "red";
  }
};
globalThis.Sprite = class {
  constructor() {
    this.size = 4;
    this.quad = true;
  }
  get name() {
    return "sprite";
  }
};
globalThis.Panel = class {
  constructor() {
    this._width = 10;
  }
  get width() {
    return this._width;
  }
  set width(value) {
    this._width = value;
  }
};
globalThis.SubPanel = class extends globalThis.Panel {};
globalThis.Base = class {
  constructor() {
    this.data = "base";
  }
};
globalThis.View = class extends globalThis.Base {};
globalThis.Holder = class {
  constructor(item) {
    this.item = item;
  }
};
globalThis.Circles = class extends globalThis.Holder {};
globalThis.keep = (item) => item;
function scaleImpl(value) {
  const number = Number(value);
  return number < 0 ? undefined : number * 2;
}
scaleImpl.domain = () => [0, 10];
globalThis.scale = scaleImpl;
function labellerImpl(value) {
  labellerImpl.calls++;
  return `<${value}>`;
}
labellerImpl.calls = 0;
globalThis.labeller = labellerImpl;
function triggerImpl(type, props) {
  triggerImpl.calls++;
  return Object.assign({ type }, props || {});
}
triggerImpl.calls = 0;
globalThis.trigger = triggerImpl;
globalThis.Howl = class {
  constructor(src) {
    this.src = src;
  }
  play() {
    return this.src.length;
  }
};
