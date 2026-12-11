### Security

- A screen answer holding a `secret_question` that carries a `value`, at any depth of a `group` or a `row`, fails the guards and puts the Journey in `failed`, so a secret the server should never send is never drawn.
- The error a Journey keeps after a transport rejects is always one the core builds from the rejection's kind and message, so a `cause` or any other field a transport adapter attached, such as the request it sent, is never kept.
