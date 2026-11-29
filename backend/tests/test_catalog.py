import pytest

from app.catalog import classify, is_child_service, is_implant_install


@pytest.mark.parametrize("service, category", [
    ("Установка имплантата", "implant"),
    ("Установка ортодонтического миниимплантата", "ortho"),
    ("Профессиональная гигиена полости рта и зубов с брекет системой( включая Optragate)", "hygiene"),
    ("Лечение кариеса молочного зуба средней степени (с анест и кофер)", "therapy"),
    ("Брекет-система на 1 зубной ряд (металлический набор)", "ortho"),
    ("Открытый синус лифтинг (1/2 челюсти)", "bone"),
    ("Керамическая вкладка, накладка, коронка Е.max", "prosthetics"),
    ("Удаление зуба сложное 2 категория", "surgery"),
    ("Компьютерная томография (КТ) 2х челюстей", "diagnostics"),
    ("Инфильтрационная анестезия", "other"),
])
def test_classify(service, category):
    assert classify(service) == category


def test_flags():
    assert is_child_service("Профессиональная гигиена полости рта \"сменный\" прикус с 6 до 12 лет")
    assert not is_child_service("Установка имплантата")
    assert is_implant_install("Установка имплантата")
    assert not is_implant_install("Установка ортодонтического миниимплантата")
