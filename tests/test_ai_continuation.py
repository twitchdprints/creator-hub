"""RC.16 bounded conversation continuation regression."""
from copy import deepcopy

from agent30 import continuation_context


def turn(question, answer):
    return {
        "question": question,
        "answer": answer
    }


assert continuation_context([]) == []
assert continuation_context(None) == []
assert continuation_context("invalid history") == []
assert continuation_context({}) == []

print("PASS: Empty and malformed history handled safely")


history = [
    turn("Question " + str(i), "Answer " + str(i))
    for i in range(8)
]

result = continuation_context(history)

assert len(result) == 4
assert result == history[-4:]

print("PASS: Only four most recent exchanges retained")
print("PASS: Chronological order preserved")


history = [
    turn("q" * 4000, "a" * 12000)
    for _ in range(4)
]

original = deepcopy(history)
result = continuation_context(history)

assert all(len(t["question"]) == 4000 for t in result)
assert all(len(t["answer"]) == 2500 for t in result[:-1])
assert len(result[-1]["answer"]) == 12000

print("PASS: Full previous questions preserved")
print("PASS: Earlier answers bounded to 2500 characters")
print("PASS: Latest answer receives 12000 characters")


total = sum(
    len(t["question"]) + len(t["answer"])
    for t in result
)

assert total == 35500

print("PASS: Historical text bounded to 35500 characters")


assert all(t["answerClipped"] is True for t in result[:-1])
assert "answerClipped" not in result[-1]
assert all("questionClipped" not in t for t in result)

print("PASS: Historical clipping accurately identified")


assert history == original

print("PASS: Original conversation remains unchanged")


production_plan = (
    "[[TITLE]]\nSynthetic production\n[[END]]\n"
    + "[[DESCRIPTION]]\n"
    + "Detailed production notes. " * 300
    + "\n[[END]]"
)

assert 2500 < len(production_plan) < 12000

result = continuation_context([
    turn("Create a detailed production plan", production_plan)
])

assert result[0]["answer"] == production_plan
assert "answerClipped" not in result[0]

print("PASS: Detailed latest production plan preserved")


result = continuation_context([
    turn("q" * 4001, "a" * 12001)
])

assert len(result[0]["question"]) == 4000
assert len(result[0]["answer"]) == 12000
assert result[0]["questionClipped"] is True
assert result[0]["answerClipped"] is True

print("PASS: Oversized latest exchange clipped and labeled")


result = continuation_context([{
    "question": "Already clipped question",
    "answer": "Already clipped answer",
    "questionClipped": True,
    "answerClipped": True
}])

assert result[0]["questionClipped"] is True
assert result[0]["answerClipped"] is True

print("PASS: Browser clipping indicators preserved")


result = continuation_context([
    turn("Question", "Answer")
])

assert "questionClipped" not in result[0]
assert "answerClipped" not in result[0]

print("PASS: Complete historical content not mislabeled")


result = continuation_context([
    None,
    "invalid",
    turn("Valid question", "Valid answer"),
    123
])

assert result == [
    turn("Valid question", "Valid answer")
]

print("PASS: Malformed history entries excluded")


result = continuation_context([
    turn({"private": "unexpected object"}, ["unexpected list"])
])

assert result == [turn("", "")]

print("PASS: Non-text historical fields excluded")


emoji = "\U0001f4f7"

result = continuation_context([
    turn(emoji * 2000, emoji * 12001)
])

assert result[0]["question"] == emoji * 2000
assert result[0]["answer"] == emoji * 12000
assert result[0]["answerClipped"] is True

print("PASS: Unicode code points preserved during clipping")


result = continuation_context([{
    "question": "Question",
    "answer": "Answer",
    "projectId": "unexpected-project",
    "secret": "unexpected-metadata",
    "questionClipped": "false",
    "answerClipped": 1
}])

assert result == [turn("Question", "Answer")]

print("PASS: Unexpected fields and invalid flags excluded")

print("=== RC16 CONTINUATION TESTS PASSED ===")
