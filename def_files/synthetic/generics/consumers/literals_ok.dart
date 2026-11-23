// Must analyze CLEAN: inline object types that keep their type parameters (literals.d.ts).
import 'package:dc/generics/literals.dart';

void main() {
  final String viaFn = fn<String>(Box<String>(value: 'x'));
  // `Box<T>` and the inline object types of `fn` and `walk` are one declaration.
  final Box<int> walked = walk<int>(Tree<int>(value: 1, children: <Tree<int>>[Tree<int>(value: 2, children: <Tree<int>>[])]));
  final int other = fn<int>(walked);
  print([viaFn, other]);
}
