// Dart side of the runtime probe for def_files/synthetic/jsinterop/realworld (D-34): the
// shapes from real packages that dart:js_interop rejects unless the bindings account for
// them, called at runtime. Expected output: main.expected.
import 'dart:js_interop';

import 'package:dc/js_interop/realworld/main.dart';
import 'package:dc/js_interop/realworld/node.dart' as konva;

@JS('makeKonvaNode')
external konva.Node makeKonvaNode(num x);

void main() {
  // An import prefix a member and a parameter of the same name would shadow.
  final holder = Node(makeKonvaNode(3));
  print(holder.node.x());
  // An import prefix that would be the built-in identifier `static`.
  print(Thing().other.label);
  // An interface extending Partial of a class that implements it.
  final StyleOptions options = Style({'scale': 2}.jsify() as StyleOptions);
  print(options.scale);
  print((options as Style).color);
  // Read-only members whose supertypes have setters of other types.
  final sprite = Sprite();
  print(sprite.size);
  print(sprite.quad);
  print(sprite.name);
  final Element element = sprite;
  print(element.size);
  // Two supertypes with different declarations of one member.
  final panel = SubPanel();
  panel.width = 25;
  print(panel.width);
  final Wide wide = panel;
  print(wide.width);
  // One generic interface reached with two sets of type arguments.
  final View<JSString> view = View<JSString>();
  print(view.data);
  final Owner<JSAny?> owner = view;
  print(owner.data);
  // Type arguments TypeScript accepts structurally for a named bound.
  final circles = Circles(Anon_Circles_constructor_0_param_0_item(kind: 'circle', r: 2));
  print(circles.item.r);
  print(keep(Shape(kind: 'square')).kind);
  // Call signatures: over a union typedef, a typedef of a primitive, and returning Event & T.
  print(scale(4.toJS));
  print(scale((-1).toJS));
  print(scale.domain().toDart.length);
  print(labeller('x'));
  print(labeller.calls);
  print(trigger('click', {'button': 1}.jsify() as JSObject).type);
  print(trigger.calls);
  // A global interface of a module class's name, extending that class.
  print(Howl('abc').play());
}
