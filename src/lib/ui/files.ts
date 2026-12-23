/** Asks for files. Resolves to none when the person changes their mind. */
export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.hidden = true;
    const finish = () => {
      input.remove();
      done([...(input.files ?? [])]);
    };
    input.addEventListener('change', finish);
    input.addEventListener('cancel', finish);
    // Safari only opens the chooser for an input that is on the page
    document.body.append(input);
    input.click();
  });
}

/** Offers something as a file to save. */
export function download(content: Blob, name: string): void {
  const link = document.createElement('a');
  const url = URL.createObjectURL(content);
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const messageOf = (problem: unknown): string =>
  problem instanceof Error && problem.message ? problem.message : 'Something went wrong. Try again.';
