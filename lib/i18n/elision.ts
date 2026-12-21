/**
 * French elides "de" / "que" before a vowel or a mute h ("les écoutes
 * d’alexisdechiara", "le logo d’Adèle"). Messages take the result as an
 * ICU `select` parameter: `{elide, select, yes {d’{name}} other {de {name}}}`.
 * Other languages ignore it. Pure, used on both sides of the boundary.
 */
export function elides(name: string): "yes" | "no" {
  const first = name.trim().normalize("NFD").charAt(0).toLowerCase();
  return /[aeiouyh]/.test(first) ? "yes" : "no";
}

/** `{ name, elide }` ready to pass to a message that names someone. */
export function nameParams<K extends string>(key: K, name: string): Record<K, string> & { elide: "yes" | "no" } {
  return { [key]: name, elide: elides(name) } as Record<K, string> & { elide: "yes" | "no" };
}
