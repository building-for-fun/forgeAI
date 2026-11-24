export type TodoStatus = "pending" | "in_progress" | "done";

export type TodoItem = {
  text: string;
  status: TodoStatus;
};

let todos: TodoItem[] = [];

export function getTodos(): readonly TodoItem[] {
  return todos;
}

export function setTodos(items: TodoItem[]): void {
  todos = items;
}

export function clearTodos(): void {
  todos = [];
}
