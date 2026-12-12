from fastapi import APIRouter, Depends, Query, Response

from domain.todo_service import TodoService
from routers.deps import Access, get_access, get_todos
from schemas import CreateTodoRequest, TodoOut, ToggleTodoRequest

router = APIRouter(prefix="/api/todos", tags=["todos"])

_USER = Query(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


@router.get("/{user_id}", response_model=list[TodoOut])
def list_todos(user_id: str, todos: TodoService = Depends(get_todos), access: Access = Depends(get_access)) -> list[TodoOut]:
    """Incomplete tasks first, earliest deadline first."""
    return todos.list_todos(access(user_id))


@router.post("", response_model=TodoOut)
def create(req: CreateTodoRequest, todos: TodoService = Depends(get_todos), access: Access = Depends(get_access)) -> TodoOut:
    return todos.create_todo(access(req.user_id), req.title, req.deadline, req.consequence)


@router.patch("/{todo_id}/toggle", response_model=TodoOut)
def toggle(todo_id: int, req: ToggleTodoRequest, todos: TodoService = Depends(get_todos), access: Access = Depends(get_access)) -> TodoOut:
    return todos.toggle_todo(access(req.user_id), todo_id, req.completed)


@router.delete("/{todo_id}", status_code=204)
def delete(todo_id: int, user_id: str = _USER, todos: TodoService = Depends(get_todos), access: Access = Depends(get_access)) -> Response:
    todos.delete_todo(access(user_id), todo_id)
    return Response(status_code=204)
