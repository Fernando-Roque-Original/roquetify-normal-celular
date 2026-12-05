# Os icones deste projeto

## Phosphor Icons

Os arquivos em `icons/phosphor/` vem do **Phosphor Icons**.

    MIT License

    Copyright (c) Phosphor Icons

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in
    all copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.

**Fonte:** https://github.com/phosphor-icons/core - **site:** https://phosphoricons.com

### O que foi baixado, e por que

**MEDIDO em 22/10/2026:** *o README do pacote `@phosphor-icons/core` descreve o
caminho do **pacote npm** (`/assets/<peso>/<nome>-<peso>.svg`) - e ele da `404`
no **repositorio**.*

> ***O caminho certo do repositorio e `/assets/<peso>/<nome>.svg` - SEM o sufixo
> do peso.*** *Descoberto **listando** a pasta, e nao lendo a documentacao.*

**31 arquivos baixados**, em `regular` e `fill`, com os nomes **do nosso app**
(`anterior.svg`, `proximo.svg`, `aleatorio.svg`, ...).

### E o formato casa com o nosso CSS

```html
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><path d="..."/></svg>
```

***`fill="currentColor"` ja vem assim*** - *que e exatamente o que o comentario do
nosso `styles.css` ja dizia: "Os icones sao SVG, nao glifos de fonte. `fill:
currentColor` faz o traco seguir a cor do botao".*

*E `viewBox="0 0 256 256"` escala sozinho: o `44x44` do botao continua mandando.*
