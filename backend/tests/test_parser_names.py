import pytest

from app.parser import person_name


@pytest.mark.parametrize("raw, expected", [
    ("ОСМАНОВ ИЛЬЯС НАРИМАНОВИЧ", "Османов Ильяс Нариманович"),
    ("Мирза Руслан Эльчин оглы", "Мирза Руслан Эльчин оглы"),
    ("ООО ЦСС Ильфа", "ООО ЦСС Ильфа"),
    ("ИВАНОВА-ПЕТРОВА  АННА", "Иванова-Петрова Анна"),
    ("ИВАНОВ И.И.", "Иванов И.И."),
    (None, None),
])
def test_person_name(raw, expected):
    assert person_name(raw) == expected
