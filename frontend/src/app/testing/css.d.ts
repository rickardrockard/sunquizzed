// A stylesheet imported as text, with { loader: 'text' }, to apply a theme in a test.
declare module '*.css' {
  const content: string;
  export default content;
}
