// An image imported as text, with { loader: 'text' }.
declare module '*.svg' {
  const content: string;
  export default content;
}
