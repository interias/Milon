from app import hero


def test_companions_one_per_class_active_and_met():
    pets = hero.companions("jaeger", [{"class": "krieger"}, {"class": "jaeger"}], [{"value": "schamane"}, {"value": None}])
    assert len(pets) == len(hero.PETS)
    by = {p["class"]: p for p in pets}
    assert by["jaeger"]["active"] and by["jaeger"]["name"] == "Funke"
    assert by["krieger"]["met"] and by["schamane"]["met"] and not by["druide"]["met"]
    assert sum(p["active"] for p in pets) == 1
