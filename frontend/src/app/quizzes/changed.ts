/** The text that says when a quiz was last changed, in the reader's time and language. */
export function changed(
  updatedAt: string,
  language: string,
  now = new Date(),
): { key: string; params: Record<string, string> } {
  const at = new Date(updatedAt);
  const time = new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit' }).format(at);
  if (at.toDateString() === now.toDateString()) {
    return { key: 'quizzes.changedToday', params: { time } };
  }
  const date = new Intl.DateTimeFormat(language, {
    day: 'numeric',
    month: 'long',
    year: at.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  }).format(at);
  return { key: 'quizzes.changedOn', params: { date, time } };
}
