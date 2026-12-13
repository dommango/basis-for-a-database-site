// The one refusal both game stores share: another device's card already uses this name.
export class NameTakenError extends Error {
  constructor(name) {
    super(`the name ${name} is taken`);
    this.code = 'name-taken';
  }
}
