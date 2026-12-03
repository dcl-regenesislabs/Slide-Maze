// Keep pure validation usable on server and client. The English message is
// useful for logs/tests; the UI translates the structured key and arguments.
export class LevelValidationError extends Error {
  constructor(public key:string,message:string,public args:Record<string,string|number>={}){
    super(message)
    this.name='LevelValidationError'
  }
}
