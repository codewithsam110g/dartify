// Must FAIL analysis, once per marked line: the variants of the Phase B findings,
// each a call TypeScript rejects.
import 'package:dc/generics/defaults.dart';
import 'package:dc/generics/inherit.dart';
import 'package:dc/generics/literals.dart' as literals;
import 'package:dc/generics/nullable.dart' as nullable;
import 'package:dc/generics/thisgeneric.dart' as this_generic;

void main() {
  // DAR-009, chained defaults: `Chain<number>` is `Chain<number, number, number[]>`.
  chained<String, num>(
    Chain<num, String, List<num>>(a: 1, b: 'x', c: [1]), // ARGUMENT_TYPE_NOT_ASSIGNABLE
    Chain<String, String, List<String>>(a: 'a', b: 'b', c: ['c']),
    Chain<String, num, List<num>>(a: 'a', b: 1, c: [2]),
  );
  // DAR-009, a default that is a generic reference: `Wrapped<boolean>` holds a `Pair<boolean, boolean>`.
  wrapped<int>(Wrapped<bool, Pair<bool, String>>(value: Pair<bool, String>(a: true, b: 'x'), t: true)); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  // DAR-021, two levels: `Leaf` takes `number[]` (`Mid<number> extends Base<number[]>`).
  Leaf(['a']); // LIST_ELEMENT_TYPE_NOT_ASSIGNABLE
  Other(1); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  // DAR-021, defaults: `OptKid extends Opt<boolean>` takes a `boolean` and an optional `boolean`.
  OptKid(true, 'x'); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  // The overrider's own type parameter is the parent's: `map<W>` takes a function returning `W`.
  final String wrong = Over('x').map<String>((String s) => 1); // RETURN_OF_INVALID_TYPE_FROM_CLOSURE
  // CA-26 in a subclass: what `Sub` inherits is a `Gen<String>`.
  final this_generic.Gen<int> bad = this_generic.Sub().clone(); // INVALID_ASSIGNMENT
  // DAR-011: `Box<T>` and `fn`'s inline object type are one generic type.
  literals.fn<String>(literals.Box<int>(value: 1)); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  literals.walk<int>(literals.Tree<int>(value: 'x', children: <literals.Tree<int>>[])); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  // DAR-010, a nullable function alias, a nullable generic collection and a slot of one.
  nullable.accepts<int>('x', (int x) {}); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  nullable.Slot<int>(current: 'x'); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  print([wrong, bad]);
}
