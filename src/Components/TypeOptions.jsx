import { TYPES, typeLabel } from "../txType";

// <option>s for the type selects
function TypeOptions({ t }) {
  return TYPES.map((type) => (
    <option key={type} value={type}>
      {typeLabel(type, t)}
    </option>
  ));
}

export default TypeOptions;
