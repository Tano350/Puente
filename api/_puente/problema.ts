// Un problema que la persona tiene que saber, ya escrito para ella ("Ese evento ya no está en Puente."). Las
// herramientas lo lanzan y el servidor lo devuelve como error de la herramienta, tal cual, para que Claude o ChatGPT
// se lo cuenten o pregunten lo que falta.
export class Problema extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'Problema'
  }
}
