## Generate the Model

```sh
ollama pull qwen3:4b
ollama create forge-fast -f Modelfile
```

Verify:

```sh
ollama show --modelfile forge-fast
```