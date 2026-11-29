// Values come from the public retailer directory. Never serialize the text the
// visitor typed into the picker, which may contain personal information.
export function retailerView(values: string[] | null) {
  return values === null ? "retailers:all" : "retailers:list:" + values.map(encodeURIComponent).join("|");
}

export function validRetailerView(value: string) {
  return value === "retailers:all" || (value.length <= 262144 &&
    /^retailers:list:(?:[A-Za-z0-9_.!~*'()%-]+(?:\|[A-Za-z0-9_.!~*'()%-]+)*)?$/.test(value));
}
