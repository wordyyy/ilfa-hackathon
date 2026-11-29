import pytest

from app.messages import doctor_display, human_period, render


@pytest.mark.parametrize("days, text", [(1, "1 день"), (5, "5 дней"), (21, "3 недели"), (90, "3 месяца"), (400, "больше года")])
def test_human_period(days, text):
    assert human_period(days) == text


def test_doctor_display():
    assert doctor_display("ОСМАНОВ ИЛЬЯС НАРИМАНОВИЧ") == "Ильяс Нариманович"
    assert doctor_display(None) == "ваш врач"


def test_render_keeps_unknown_placeholders():
    assert render("Привет, {имя}! {неизвестно}", {"имя": "Анна"}) == "Привет, Анна! {неизвестно}"
